-- КРАШТЕСТ · миграция для правок краштеста UX (v1.1)
-- Идемпотентна: безопасно выполнять повторно в Supabase SQL Editor.
-- Фронтенд работает и без неё (сохраняя новые поля в локальном оверлее),
-- но после миграции теги, диапазоны, просмотры и карьерные поля видны всем.

begin;

-- 1. Истории: диапазоны потерь, теги, просмотры и счётчики
alter table public.failures
  add column if not exists money_range text default 'none',
  add column if not exists nonmaterial_loss text,
  add column if not exists tags text[] default '{}',
  add column if not exists views integer not null default 0,
  add column if not exists comments_count integer not null default 0,
  add column if not exists donations_total integer not null default 0;

alter table public.failures
  drop constraint if exists failures_money_range_check;
alter table public.failures
  add constraint failures_money_range_check
  check (money_range in ('none', 'lt10k', '10k_100k', '100k_1m', 'gt1m'));

create index if not exists failures_tags_idx on public.failures using gin (tags);
create index if not exists failures_status_likes_idx on public.failures (status, likes desc);

-- 1б. Жизненные категории вместо узкотехнических: снимаем старый CHECK на category,
-- если он был в исходной схеме, и разрешаем новые + старые коды (старые строки не ломаются).
do $$
declare
  c record;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.failures'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%category%'
  loop
    execute format('alter table public.failures drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.failures
  add constraint failures_category_check
  check (category in (
    'love', 'friendship', 'family', 'work', 'money', 'mind', 'chaos',
    'production', 'startup', 'career', 'techdebt', 'rejections', 'other'
  ));

-- 1в. Снимаем возможные varchar(n) и CHECK на длину текста из старой схемы (v1.3.2)
do $$
declare
  col record;
  con record;
  tbl text;
begin
  for col in
    select table_name, column_name
      from information_schema.columns
     where table_schema = 'public'
       and table_name in ('failures', 'comments', 'users')
       and data_type in ('character varying', 'character')
  loop
    execute format('alter table public.%I alter column %I type text', col.table_name, col.column_name);
  end loop;
  foreach tbl in array array['failures', 'comments', 'users']
  loop
    for con in
      select conname, pg_get_constraintdef(oid) as def
        from pg_constraint
       where conrelid = format('public.%I', tbl)::regclass
         and contype = 'c'
    loop
      if con.def ~* '(char_length|character_length|\blength\s*\()' then
        execute format('alter table public.%I drop constraint %I', tbl, con.conname);
      end if;
    end loop;
  end loop;
end $$;

-- 2. Карьерный профиль автора и запрос верификации (перенесён из формы истории)
alter table public.users
  add column if not exists display_name text,
  add column if not exists specialization text,
  add column if not exists grade text,
  add column if not exists github text,
  add column if not exists telegram text,
  add column if not exists linkedin text,
  add column if not exists resume text,
  add column if not exists open_to_work boolean not null default false,
  add column if not exists verified_requested boolean not null default false,
  add column if not exists avatar_url text,
  add column if not exists avatar_emoji text;

-- 3. Комментарии: профиль автора, анонимность, ответы и лайки.
-- Идентификаторы связей храним как text, чтобы миграция работала и с bigint, и с uuid PK.
alter table public.comments
  add column if not exists user_login text,
  add column if not exists user_id text,
  add column if not exists anonymous boolean not null default false,
  add column if not exists parent_id text,
  add column if not exists likes integer not null default 0;

create index if not exists comments_failure_parent_idx on public.comments (failure_id, parent_id);

-- 4. Отдельный журнал поддержки Граблями (не смешивается с комментариями)
create table if not exists public.donations (
  id bigint generated always as identity primary key,
  failure_id text not null,
  sender_id text,
  recipient_id text,
  amount integer not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index if not exists donations_failure_idx on public.donations (failure_id);

alter table public.donations enable row level security;
drop policy if exists "donations_insert_anon" on public.donations;
create policy "donations_insert_anon" on public.donations
  for insert to anon, authenticated with check (amount > 0 and amount <= 100000);
drop policy if exists "donations_select_public" on public.donations;
create policy "donations_select_public" on public.donations
  for select to anon, authenticated using (true);

-- 5. Жалобы на истории (⋯ → Пожаловаться): читать может только service_role/модератор
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  failure_id text not null,
  reason text not null,
  details text,
  status text not null default 'new' check (status in ('new', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

alter table public.reports enable row level security;
drop policy if exists "reports_insert_anon" on public.reports;
create policy "reports_insert_anon" on public.reports
  for insert to anon, authenticated with check (char_length(reason) > 0);

-- 6. Безопасные обращения «Предложить работу» (публичного SELECT нет)
create table if not exists public.job_offers (
  id bigint generated always as identity primary key,
  to_login text not null,
  failure_id text,
  company text not null,
  contact text not null,
  message text not null,
  status text not null default 'new',
  created_at timestamptz not null default now()
);

alter table public.job_offers enable row level security;
drop policy if exists "job_offers_insert_anon" on public.job_offers;
create policy "job_offers_insert_anon" on public.job_offers
  for insert to anon, authenticated with check (
    char_length(company) > 0 and char_length(contact) > 0 and char_length(message) > 0
  );

-- 7. Атомарный инкремент просмотров (используется как основной путь; PATCH остаётся fallback)
create or replace function public.increment_failure_views(p_failure_id text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  new_views integer;
begin
  update public.failures
     set views = coalesce(views, 0) + 1
   where id::text = p_failure_id and status = 'approved'
  returning views into new_views;
  return coalesce(new_views, 0);
end;
$$;

grant execute on function public.increment_failure_views(text) to anon, authenticated;

-- 8. Публичный бакет аватаров (256x256). Если его нет, фронтенд пробует failure-photos,
-- а затем сохраняет компактный data URL прямо в users.avatar_url.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read" on storage.objects
  for select to anon, authenticated using (bucket_id = 'avatars');

drop policy if exists "avatars_public_write" on storage.objects;
create policy "avatars_public_write" on storage.objects
  for insert to anon, authenticated with check (
    bucket_id = 'avatars'
    and (storage.extension(name) in ('png', 'jpg', 'jpeg', 'webp', 'gif'))
  );

drop policy if exists "avatars_public_update" on storage.objects;
create policy "avatars_public_update" on storage.objects
  for update to anon, authenticated using (bucket_id = 'avatars') with check (bucket_id = 'avatars');

commit;

-- ВАЖНО: текущая схема проекта хранит пароли в public.users и проверяет их запросом
-- с публичным anon-ключом. Для публичного продакшена рекомендуется перевести вход
-- на Supabase Auth и открыть наружу только безопасную витрину public_profiles
-- без колонки password.
