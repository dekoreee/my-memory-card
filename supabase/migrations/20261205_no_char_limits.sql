-- КРАШТЕСТ v1.3.2 · Снятие всех серверных лимитов на длину текста
-- Идемпотентна: безопасно выполнять повторно в Supabase SQL Editor.
-- 1) Переводит текстовые колонки из varchar(n) в неограниченный text.
-- 2) Удаляет CHECK-ограничения на длину текста (char_length / length).
-- 3) Обновляет RLS-политики жалоб и предложений работы без верхних лимитов символов.

begin;

do $$
declare
  col record;
  con record;
  tbl text;
begin
  -- varchar(n) -> text
  for col in
    select table_name, column_name
      from information_schema.columns
     where table_schema = 'public'
       and table_name in ('failures', 'comments', 'users', 'reports', 'job_offers')
       and data_type in ('character varying', 'character')
  loop
    execute format('alter table public.%I alter column %I type text', col.table_name, col.column_name);
  end loop;

  -- CHECK-ограничения на длину текста (не трогаем списки категорий и статусов)
  foreach tbl in array array['failures', 'comments', 'users', 'reports', 'job_offers']
  loop
    if to_regclass(format('public.%I', tbl)) is null then
      continue;
    end if;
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

alter table if exists public.reports
  alter column details drop not null;
alter table if exists public.reports enable row level security;
drop policy if exists "reports_insert_anon" on public.reports;
create policy "reports_insert_anon" on public.reports
  for insert to anon, authenticated with check (char_length(reason) > 0);

alter table if exists public.job_offers enable row level security;
drop policy if exists "job_offers_insert_anon" on public.job_offers;
create policy "job_offers_insert_anon" on public.job_offers
  for insert to anon, authenticated with check (
    char_length(company) > 0 and char_length(contact) > 0 and char_length(message) > 0
  );

commit;
