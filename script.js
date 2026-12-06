// КРАШТЕСТ — script.js
// Логика музея провалов: модерация, 2-шаговая форма, черновики, /fail/:id,
// безопасная поддержка Граблями, комментарии с ответами, профиль и друзья.
(() => {
  'use strict';

  // === КОНФИГУРАЦИЯ И ХРАНИЛИЩЕ ===
  const SUPABASE_URL = 'https://avetjlmayllbgxeqvmdz.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_1zclLJB4IO0wy5GUmOQClw_pDTkNRUC';
  const SUPABASE_HEADERS = { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY };
  const API_TIMEOUT_MS = 5500;

  const KEYS = {
    localFailures: 'anti_portfolio_local_failures_v1',
    likes: 'anti_portfolio_likes_v1',
    user: 'anti_portfolio_user_v1',
    localComments: 'anti_portfolio_local_comments_v1',
    localUsers: 'anti_portfolio_local_users_v1',
    career: 'krashtest_career_profile_v1',
    roadmap: 'krashtest_roadmap_votes_v1',
    bookmarks: 'krashtest_bookmarks_v1',
    commentLikes: 'krashtest_comment_likes_v1',
    failureMeta: 'krashtest_failure_meta_v1',
    commentMeta: 'krashtest_comment_meta_v1',
    publicProfiles: 'krashtest_public_profiles_v1',
    localFriends: 'krashtest_local_friends_v1',
    donations: 'krashtest_donations_v1',
    reports: 'krashtest_reports_v1',
    jobOffers: 'krashtest_job_offers_v1',
    sidebar: 'sidebarHidden',
  };

  const memoryStore = new Map();
  const storage = {
    get(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw !== null) return JSON.parse(raw);
      } catch { /* приватный режим / file:// / квота */ }
      return memoryStore.has(key) ? memoryStore.get(key) : fallback;
    },
    set(key, value) {
      memoryStore.set(key, value);
      try { window.localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
    },
    remove(key) {
      memoryStore.delete(key);
      try { window.localStorage.removeItem(key); } catch { /* ignore */ }
    },
  };

  const CATEGORIES = {
    love: { label: 'Любовь и бывшие', icon: '💔' },
    friendship: { label: 'Дружба и доверие', icon: '🤝' },
    family: { label: 'Семья и быт', icon: '🏠' },
    work: { label: 'Работа и карьера', icon: '💼' },
    money: { label: 'Деньги и долги', icon: '💸' },
    mind: { label: 'Себя не понял', icon: '🧠', hint: 'психология, выгорание, загоны, здоровье' },
    chaos: { label: 'Дичь и случай', icon: '🌪️', hint: 'бытовые фейлы, тусовки, поездки' },
  };

  // Обратная совместимость со старыми техническими категориями в БД и localStorage
  const LEGACY_CATEGORY_MAP = {
    production: 'work',
    techdebt: 'work',
    career: 'work',
    rejections: 'work',
    startup: 'money',
    other: 'chaos',
  };

  function normalizeCategory(value, fallback = 'chaos') {
    const key = String(value || '').trim();
    if (Object.prototype.hasOwnProperty.call(CATEGORIES, key)) return key;
    if (Object.prototype.hasOwnProperty.call(LEGACY_CATEGORY_MAP, key)) return LEGACY_CATEGORY_MAP[key];
    return fallback;
  }

  const MAX_PHOTOS = 5;
  const MAX_GIF_BYTES = 2 * 1024 * 1024;
  const MAX_DRAFT_PHOTO_CHARS = 900000;
  const MAX_AVATAR_INPUT_BYTES = 8 * 1024 * 1024;
  const MAX_AVATAR_GIF_BYTES = 1024 * 1024;
  const MAX_AVATAR_DATA_CHARS = 220000;
  const AVATAR_EMOJIS = ['🦊', '🐙', '🤖', '🐈‍⬛', '☕', '⚡', '🌾', '💀', '🐸', '🦉', '👾', '🔥'];
  const PAGE_SIZE = 12;

  const DEFAULT_META = {
    title: 'КРАШТЕСТ — честная база опыта, ошибок и выводов',
    description: 'Истории провалов: что пошло не так, к чему это привело и какой урок из этого вынесли.',
  };

  const $ = (id) => document.getElementById(id);
  const scriptSrc = document.currentScript && document.currentScript.src ? document.currentScript.src : window.location.href;
  const APP_BASE = new URL('.', scriptSrc).pathname.replace(/\/$/, '');

  // === УТИЛИТЫ ===
  function escapeHtml(value = '') {
    return String(value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString('ru-RU');
  }

  function toValidDate(value) {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function formatDate(value) {
    const d = toValidDate(value);
    return d ? d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  }

  function formatDateShort(value) {
    const d = toValidDate(value);
    return d ? d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
  }

  function formatTimeShort(value) {
    const d = toValidDate(value) || new Date();
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }

  function formatDateTime(value) {
    const d = toValidDate(value);
    return d ? d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  }

  function truncate(text, max = 160) {
    const s = String(text || '').trim();
    return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
  }

  function parseTags(input) {
    const rawList = Array.isArray(input) ? input : String(input || '').split(/[,#\n]+/);
    const seen = new Set();
    const result = [];
    for (const item of rawList) {
      const tag = String(item || '')
        .trim()
        .replace(/^#+/, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_+\-.]/gu, '');
      if (tag.length >= 1 && !seen.has(tag)) {
        seen.add(tag);
        result.push(tag);
        if (result.length >= 5) break;
      }
    }
    return result;
  }

  function normalizeUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, '')}`;
    try {
      const url = new URL(withProto);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
      return url.href;
    } catch { return ''; }
  }

  function telegramHandle(value) {
    const raw = String(value || '').trim().replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '').replace(/^@/, '').split('/')[0];
    return /^[a-zA-Z0-9_]+$/.test(raw) ? raw : '';
  }

  function isSafeImageSrc(src) {
    if (typeof src !== 'string' || !src) return false;
    if (/^https:\/\/[^\s]+$/i.test(src)) return true;
    return /^data:image\/(png|jpe?g|webp|gif|svg\+xml);(base64|charset=utf-8|utf8),/i.test(src);
  }

  function initials(name) {
    const clean = String(name || 'К').replace(/^@/, '').trim();
    if (!clean || clean === 'Автор скрыт' || clean === 'Анонимно') return '?';
    const parts = clean.split(/[\s._-]+/).filter(Boolean);
    return (parts.length > 1 ? parts[0][0] + parts[1][0] : clean.slice(0, 2)).toUpperCase();
  }

  function colorHue(seed) {
    const s = String(seed || 'krashtest');
    let hash = 0;
    for (let i = 0; i < s.length; i++) hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
    return Math.abs(hash) % 360;
  }

  function normalizeAvatarUrl(value) {
    const src = String(value || '').trim();
    if (!src) return '';
    if (/^https:\/\/[^\s]+$/i.test(src) && src.length <= 2048) return src;
    if (src.length <= MAX_AVATAR_DATA_CHARS && /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(src)) return src;
    return '';
  }

  function normalizeAvatarEmoji(value) {
    const emoji = String(value || '').trim();
    return AVATAR_EMOJIS.includes(emoji) ? emoji : '';
  }

  function avatarParts(person = {}) {
    const url = normalizeAvatarUrl(person.avatarUrl ?? person.avatar_url);
    const emoji = url ? '' : normalizeAvatarEmoji(person.avatarEmoji ?? person.avatar_emoji);
    const name = person.name || person.displayName || person.display_name || person.login || 'Участник';
    return { url, emoji, name, hue: colorHue(person.login || name) };
  }

  function avatarInnerHtml(parts) {
    if (parts.url) return `<img class="avatar-img" src="${escapeHtml(parts.url)}" alt="" loading="lazy">`;
    if (parts.emoji) return `<span class="avatar-emoji">${escapeHtml(parts.emoji)}</span>`;
    return escapeHtml(initials(parts.name));
  }

  function avatarHtml(person, cls = 'avatar') {
    const p = avatarParts(person);
    return `<span class="${cls}${p.url ? ' has-image' : ''}" style="--avatar-hue:${p.hue}" aria-hidden="true">${avatarInnerHtml(p)}</span>`;
  }

  function renderAvatarInto(el, person) {
    if (!el) return;
    const p = avatarParts(person);
    el.style.setProperty('--avatar-hue', String(p.hue));
    el.classList.toggle('has-image', Boolean(p.url));
    el.innerHTML = avatarInnerHtml(p);
  }

  function getCurrentAvatarPerson() {
    if (!currentUser) return { name: 'Гость', login: '' };
    const career = loadCareerProfile();
    return {
      name: currentDisplayName(),
      login: currentUser.login,
      avatarUrl: career.avatarUrl ?? currentUser.avatar_url ?? '',
      avatarEmoji: career.avatarEmoji ?? currentUser.avatar_emoji ?? '',
    };
  }

  function readingMinutes(item) {
    const text = [item.context, item.decision, item.outcome, item.lesson].join(' ');
    const words = text.split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / 170));
  }

  function categoryTagHtml(category) {
    const cat = CATEGORIES[normalizeCategory(category)];
    const hint = cat.hint ? ` title="${escapeHtml(cat.hint)}"` : '';
    return `<span class="category-tag"${hint}>${cat.icon} ${escapeHtml(cat.label)}</span>`;
  }

  function tagChipsHtml(tags, { interactive = true, active = '' } = {}) {
    if (!tags || !tags.length) return '';
    return `<div class="tag-chips">${tags.map((tag) => interactive
      ? `<button type="button" class="tag-chip${active === tag ? ' is-active' : ''}" data-action="filter-tag" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`
      : `<span class="tag-chip tag-chip-static">#${escapeHtml(tag)}</span>`).join('')}</div>`;
  }

  async function copyText(text) {
    const value = String(text ?? '');
    if (navigator.clipboard && window.isSecureContext !== false) {
      try { await navigator.clipboard.writeText(value); return true; } catch { /* fallback ниже */ }
    }
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none;';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try { ta.setSelectionRange(0, value.length); } catch { /* ignore */ }
    let ok = false;
    try { ok = Boolean(document.execCommand && document.execCommand('copy')); } catch { ok = false; }
    ta.remove();
    return ok;
  }

  async function hashPassword(password) {
    try {
      if (window.crypto && window.crypto.subtle && window.TextEncoder) {
        const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(`krashtest:${password}`));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch { /* неподдерживаемое окружение */ }
    return '';
  }

  // === СОСТОЯНИЕ ===
  let currentUser = storage.get(KEYS.user, null);
  let remoteFailures = [];
  let remoteOnline = false;
  let dataReady = false;
  let statsCache = null;
  let localFailures = storage.get(KEYS.localFailures, []);
  let failureMeta = storage.get(KEYS.failureMeta, {});
  let commentMeta = storage.get(KEYS.commentMeta, {});
  let publicProfiles = storage.get(KEYS.publicProfiles, {});

  let currentSection = 'home';
  let currentView = 'all';
  let friendsSubView = 'main';
  let currentFilter = 'all';
  let activeTag = '';
  let searchQuery = '';
  let sortMode = 'newest';
  let visibleCount = PAGE_SIZE;

  let activeDetailId = null;
  let detailMode = null; // 'modal' | 'page'
  let detailComments = [];
  let replyTarget = null;
  let selectedTipAmount = 25;
  let donationBusy = false;

  let editingId = null;
  let currentFormStep = 1;
  let photos = [];
  let formTouched = false;
  let draftTimer = null;
  let resumeAfterAuth = false;

  let activeProfileLogin = null;
  let activeProfileData = null;
  let shareFailureId = null;
  let reportFailureId = null;
  let avatarSaveSeq = 0;
  let lightboxState = { photos: [], index: 0 };
  let resolveConfirm = null;
  let searchDebounceTimer = null;
  let disposed = false;
  const toastTimers = new Set();
  const dialogStack = [];

  function isRemoteId(id) { return id !== null && id !== undefined && !String(id).startsWith('local_'); }
  function isRemoteUser(user = currentUser) { return Boolean(user && isRemoteId(user.id)); }
  function userKey(user = currentUser) { return String(user?.id || user?.login || 'guest'); }
  function draftKey(user = currentUser) { return `krashtest_draft_v2:${userKey(user)}`; }

  // === API SUPABASE С МЯГКИМ ОТКАЗОМ ===
  async function api(path, opts = {}, timeoutMs = API_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
        ...opts,
        signal: controller.signal,
        headers: { ...SUPABASE_HEADERS, ...(opts.headers || {}) },
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      if (!res.ok) {
        const code = data && data.code ? ` ${data.code}` : '';
        const msg = data && data.message ? data.message : text;
        throw new Error(`${res.status}${code}: ${msg}`);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function isNetworkError(err) {
    return err instanceof TypeError || err?.name === 'AbortError' || /failed to fetch|network|abort|load failed/i.test(err?.message || '');
  }

  function isSchemaError(err) {
    return /\b(400|404|PGRST204|PGRST205|42703)\b|column .* (not found|does not exist)|could not find/i.test(err?.message || '');
  }

  async function apiWithColumnFallback(path, opts, optionalColumns) {
    try {
      return await api(path, opts);
    } catch (err) {
      if (!isSchemaError(err) || !opts.body) throw err;
      const body = JSON.parse(opts.body);
      const msg = String(err?.message || '');
      const namedCol = msg.match(/['"`]([a-zA-Z0-9_]+)['"`]\s+column/i)?.[1]
        || msg.match(/column\s+(?:\w+\.)?([a-zA-Z0-9_]+)\s+does not exist/i)?.[1];
      if (namedCol && optionalColumns.includes(namedCol) && Object.prototype.hasOwnProperty.call(body, namedCol)) {
        const next = { ...body };
        delete next[namedCol];
        return apiWithColumnFallback(path, { ...opts, body: JSON.stringify(next) }, optionalColumns);
      }
      let changed = false;
      for (const col of optionalColumns) {
        if (Object.prototype.hasOwnProperty.call(body, col)) { delete body[col]; changed = true; }
      }
      if (!changed) throw err;
      return api(path, { ...opts, body: JSON.stringify(body) });
    }
  }

  function stripSensitiveUser(u) {
    if (!u || typeof u !== 'object') return {};
    const { password, password_hash, passwordHash, ...safe } = u;
    return safe;
  }

  // === ДЕМО-ДАННЫЕ (только когда сервер недоступен) ===
  function demoImage(label, accent) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480"><rect width="800" height="480" rx="20" fill="#111118"/><rect x="24" y="24" width="752" height="48" rx="10" fill="#1d1d28"/><circle cx="52" cy="48" r="7" fill="#ff4757"/><circle cx="76" cy="48" r="7" fill="#ffa502"/><circle cx="100" cy="48" r="7" fill="#2ed573"/><text x="40" y="130" fill="#a5a5b8" font-family="monospace" font-size="24">$ deploy --production</text><text x="40" y="185" fill="${accent}" font-family="monospace" font-size="26">ERROR: relation does not exist</text><text x="40" y="250" fill="#f2f2f7" font-family="sans-serif" font-size="30" font-weight="700">${label}</text><text x="40" y="420" fill="#7c7c90" font-family="monospace" font-size="20">КРАШТЕСТ · демонстрационный кадр</text></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function getDemoFailures() {
    return [
      {
        id: 'local_demo_1',
        title: 'Откатил миграцию вместе с заказами за последние сутки',
        category: 'work',
        tags: ['postgresql', 'миграции', 'бэкапы'],
        context: 'Backend-разработчик в финтехе. В пятницу выкатывали новую схему возвратов. Бэкап делался по расписанию раз в сутки ночью, а перед миграцией снапшот никто вручную не снимал.',
        decision: 'Миграция упала на половине данных. Не разобравшись в логах, я запустил down-миграцию, которая пересоздала таблицу заказов по старой схеме — без сверки журнала репликации.',
        outcome: 'Заказы за 14 часов пропали из основной базы. Поддержка не видела оплаты, клиенты писали в чат. Восстанавливали из WAL-архивов почти 9 часов вместе с DevOps.',
        lesson: 'Перед любой необратимой миграцией делаем ручной снапшот и проверяем восстановление на стейджинге. Down-миграция на проде без второй пары глаз теперь заблокирована в CI.',
        anonymous: false,
        author_name: 'Кирилл М.',
        user_login: 'kirill.demo',
        likes: 48,
        views: 342,
        comments_count: 2,
        created_at: '2026-12-02T18:20:00Z',
        photos: [demoImage('Миграция без снапшота', '#ff4757'), demoImage('WAL restore · 9 часов', '#ffa502')],
        _profile: { displayName: 'Кирилл М.', specialization: 'Backend-разработчик', grade: 'Senior', openToWork: false },
      },
      {
        id: 'local_demo_2',
        title: 'Нанял друга в стартап без тестового — и полгода закрывал его задачи сам',
        category: 'friendship',
        tags: ['найм', 'стартап', 'выгорание'],
        context: 'Сооснователь небольшого B2B-сервиса. Нужно было быстро собрать MVP, бюджет был на одного разработчика. Друг казался надёжным и знал предметную область.',
        decision: 'Пропустили тестовое задание и код-ревью пробного спринта «по доверию». Доступы к репозиторию и аналитике выдали сразу полные, без договорённостей о критериях приёмки.',
        outcome: 'Через три месяца выяснилось, что половина экранов работает только на моках. Пришлось замораживать продажи, переписывать ядро и тяжело расставаться с другом.',
        lesson: 'Дружба не заменяет оплачиваемую тестовую неделю с конкретным результатом. Теперь у любого кандидата — одинаковый ворксемпл, критерии приёмки и короткий испытательный контур.',
        anonymous: true,
        author_name: 'Анонимно',
        user_login: null,
        likes: 37,
        views: 289,
        comments_count: 1,
        created_at: '2026-11-29T11:10:00Z',
        photos: [],
      },
      {
        id: 'local_demo_3',
        title: 'Согласилась на «опционы вместо нормальной зарплаты» без вопросов про вестинг',
        category: 'money',
        tags: ['оффер', 'переговоры', 'стартап'],
        context: 'Frontend-разработчик, уровень Middle. На финальном этапе фаундер нарисовал красивую капитализацию через три года и предложил оклад на 25% ниже рынка.',
        decision: 'Я стеснялась показаться меркантильной и не попросила документы по опционной программе: strike price, cliff, что происходит при увольнении. Согласилась по устному обещанию.',
        outcome: 'Через год выяснилось, что опционного пула юридически не существует, а оклад не индексировали. При уходе в переговорах опереться было не на что.',
        lesson: 'Всё, что не записано в оффере и договоре, стоит ноль. Теперь до выхода задаю список из 12 вопросов про деньги, вестинг и условия выхода — спокойно и письменно.',
        anonymous: false,
        author_name: 'Аня',
        user_login: 'anya.demo',
        likes: 31,
        views: 214,
        comments_count: 0,
        created_at: '2026-11-26T09:40:00Z',
        photos: [],
        _profile: { displayName: 'Аня', specialization: 'Frontend-разработчик', grade: 'Middle+', openToWork: true, telegram: '', github: '', resume: '' },
      },
      {
        id: 'local_demo_4',
        title: '72 отказа без собеседований из-за резюме со списком технологий',
        category: 'work',
        tags: ['резюме', 'поиск-работы', 'джун'],
        context: 'Начинающий QA-инженер после курсов. Откликался на 5–7 вакансий в день одним и тем же PDF с перечнем «Postman, SQL, Jira, Charles» и блоком «о себе: стрессоустойчивый».',
        decision: 'Не адаптировал сопроводительное письмо и не описывал ни одного найденного бага: что проверял, как воспроизвёл и почему это было важно для пользователя.',
        outcome: '72 молчаливых отказа подряд. Я уже решил, что «в айти меня не возьмут», пока тест-лид из комьюнити не разобрал моё резюме за 20 минут.',
        lesson: 'Рекрутер ищет доказательства мышления, а не словарь инструментов. Заменил список технологий тремя мини-разборами багов — следующие 10 откликов дали 4 интервью.',
        anonymous: false,
        author_name: 'Тимур',
        user_login: 'timur.demo',
        likes: 24,
        views: 176,
        comments_count: 0,
        created_at: '2026-11-21T15:00:00Z',
        photos: [],
        _profile: { displayName: 'Тимур', specialization: 'QA-инженер', grade: 'Junior', openToWork: true },
      },
      {
        id: 'local_demo_5',
        title: 'Вернулся к бывшей «просто поговорить» и повторил тот же год ссор',
        category: 'love',
        tags: ['отношения', 'границы', 'расставание'],
        context: 'Расстались после двух лет отношений: оба устали от ревности и разговоров через обиды. Через месяц тишины пришло сообщение «я всё поняла, давай попробуем заново».',
        decision: 'Согласился сойтись сразу, не обсудив ни правил общения в конфликте, ни того, что каждый готов менять. Решил, что само желание быть вместе решит старые проблемы.',
        outcome: 'Через три недели вернулись те же сцены, только теперь с упрёками «мы же дали второй шанс». Расставание во второй раз далось намного тяжелее.',
        lesson: 'Возвращаться имеет смысл только к новым договорённостям, а не к старым чувствам. Теперь перед вторым шансом — честный разговор о конкретных изменениях или пауза.',
        anonymous: true,
        author_name: 'Анонимно',
        user_login: null,
        likes: 19,
        views: 154,
        comments_count: 0,
        created_at: '2026-11-24T19:00:00Z',
        photos: [],
      },
      {
        id: 'local_demo_6',
        title: 'Нанял бригаду ремонта «от соседа» без сметы и этапов оплаты',
        category: 'family',
        tags: ['ремонт', 'квартира', 'договор'],
        context: 'Семья с маленьким ребёнком, нужно было за месяц сделать ремонт перед заездом. Сосед порекомендовал знакомого прораба — цена на словах показалась приятной.',
        decision: 'Перевёл 70% авансом за материалы и работу без договора, чеков и поэтапной приёмки, чтобы «не тратить время на бюрократию».',
        outcome: 'Через две недели бригада стала пропадать, половину материалов купили втридорога, проводку пришлось переделывать другим мастерам. Съёмная квартира съела ещё два месяца аренды.',
        lesson: 'Даже по рекомендации — договор, смета с чеками и оплата только за принятый этап. Аванс больше 20–30% без обеспечения больше не перевожу.',
        anonymous: false,
        author_name: 'Олег',
        user_login: 'oleg.demo',
        likes: 16,
        views: 131,
        comments_count: 0,
        created_at: '2026-11-23T12:00:00Z',
        photos: [],
        _profile: { displayName: 'Олег', specialization: 'Продакт-менеджер', grade: 'Middle', openToWork: false },
      },
      {
        id: 'local_demo_7',
        title: 'Полгода списывал выгорание на «слабый характер» и довёл себя до панических атак',
        category: 'mind',
        tags: ['выгорание', 'здоровье', 'сон'],
        context: 'После переезда и смены работы спал по 5 часов, отменял встречи с друзьями и каждый вечер проверял рабочие чаты. Казалось, что отдыхать «некогда и стыдно».',
        decision: 'Вместо отпуска и врача купил курс по продуктивности и добавил утренние тренировки в 6 утра — решил «взять себя в руки».',
        outcome: 'На совещании случилась первая паническая атака. Пришлось срочно брать больничный и полностью пересобирать режим сна и нагрузки с психотерапевтом.',
        lesson: 'Истощение не лечится ещё большим напряжением. Первые сигналы — недели без сна и раздражительность — теперь повод снизить нагрузку и пойти к специалисту, а не ускориться.',
        anonymous: true,
        author_name: 'Анонимно',
        user_login: null,
        likes: 27,
        views: 203,
        comments_count: 0,
        created_at: '2026-11-27T20:00:00Z',
        photos: [],
      },
      {
        id: 'local_demo_8',
        title: 'Купил билеты на 00:20 и приехал в аэропорт сутками позже',
        category: 'chaos',
        tags: ['поездки', 'аэропорт', 'невнимательность'],
        context: 'Первый совместный отпуск за два года, вылет ночью в пятницу. В голове держал «вечер пятницы — собраться и поехать в аэропорт».',
        decision: 'Не сверил дату на билете с календарём: вылет 00:20 в пятницу означает, что в аэропорт нужно ехать вечером четверга. Приехал вечером пятницы.',
        outcome: 'Рейс улетел ровно сутки назад, тариф был невозвратный. Новые билеты на ближайшее утро обошлись почти как весь первый перелёт.',
        lesson: 'Любой рейс между 00:00 и 03:00 сразу записываю в календарь как «ехать в аэропорт вечером предыдущего дня» с будильником и совместным событием для попутчика.',
        anonymous: false,
        author_name: 'Марат',
        user_login: 'marat.demo',
        likes: 22,
        views: 168,
        comments_count: 0,
        created_at: '2026-11-25T08:30:00Z',
        photos: [],
        _profile: { displayName: 'Марат', specialization: 'Системный аналитик', grade: 'Senior', openToWork: false },
      },
    ];
  }

  function getDemoComments() {
    return [
      { id: 'local_demo_c1', failure_id: 'local_demo_1', author: 'Даша', user_login: 'dasha.demo', text: 'Боль знакомая. Мы после похожего случая сделали автоматический снапшот шагом пайплайна — без него деплой просто не стартует.', created_at: '2026-12-03T10:00:00Z', likes: 6 },
      { id: 'local_demo_c2', failure_id: 'local_demo_1', author: 'Кирилл М.', user_login: 'kirill.demo', parent_id: 'local_demo_c1', text: 'Да, у нас теперь тоже шаг в CI плюс обязательный чек-лист в описании релиза.', created_at: '2026-12-03T11:15:00Z', likes: 3 },
      { id: 'local_demo_c3', failure_id: 'local_demo_2', author: 'Максим', user_login: 'max.demo', text: 'Спасибо за честность про друга. Это самый тяжёлый тип ошибки — обсуждать деньги и сроки с близкими страшнее всего.', created_at: '2026-11-30T14:00:00Z', likes: 4 },
    ];
  }

  // === НОРМАЛИЗАЦИЯ И ВЛАДЕЛЬЦЫ ===
  function isOwner(f) {
    if (!currentUser || !f) return false;
    const uid = currentUser.id != null ? String(currentUser.id) : '';
    const login = String(currentUser.login || currentUser.username || '');
    return Boolean(
      (uid && f.userId && String(f.userId) === uid) ||
      (login && f.ownerLogin && String(f.ownerLogin) === login) ||
      (login && !f.anonymous && f.userLogin && String(f.userLogin) === login)
    );
  }

  function careerKey(user = currentUser) {
    return `${KEYS.career}:${user?.id || user?.login || 'guest'}`;
  }

  function loadCareerProfile(user = currentUser) {
    return storage.get(careerKey(user), {}) || {};
  }

  function normalizeFailure(raw, metaOverride) {
    const id = String(raw.id);
    const meta = metaOverride || failureMeta[id] || {};
    const merged = { ...raw, ...meta, id: raw.id };
    merged.views = Math.max(Number(raw.views ?? raw.view_count) || 0, Number(meta.views) || 0);
    merged.likes = Math.max(Number(raw.likes) || 0, Number(meta.likes) || 0);
    merged.comments_count = Math.max(Number(raw.comments_count) || 0, Number(meta.comments_count) || 0);
    merged.donations_total = Math.max(Number(raw.donations_total) || 0, Number(meta.donations_total) || 0);
    const anonymous = Boolean(merged.anonymous ?? merged.is_anonymous);
    const userLoginRaw = merged.user_login || merged.author_login || merged.owner_login || '';
    const authorRaw = merged.author_name || merged.author || '';
    const owned = Boolean(currentUser && (
      (merged.user_id && String(merged.user_id) === String(currentUser.id)) ||
      (merged.owner_login && String(merged.owner_login) === String(currentUser.login)) ||
      (!anonymous && userLoginRaw && String(userLoginRaw) === String(currentUser.login))
    ));

    // Для анонимной истории публичная модель не содержит логина и имени автора.
    const userLogin = anonymous && !owned ? '' : String(userLoginRaw || '');
    const author = anonymous && !owned ? 'Анонимно' : String(authorRaw || userLogin || 'Участник');

    return {
      id,
      title: String(merged.title || 'Без названия').trim(),
      category: normalizeCategory(merged.category),
      tags: parseTags(merged.tags),
      context: String(merged.context || merged.story || '').trim(),
      decision: String(merged.decision || '').trim(),
      outcome: String(merged.outcome || '').trim(),
      lesson: String(merged.lesson || '').trim(),
      photos: (Array.isArray(merged.photos) ? merged.photos : []).filter(isSafeImageSrc).slice(0, MAX_PHOTOS),
      anonymous,
      author,
      userLogin,
      userId: merged.user_id || null,
      ownerLogin: merged.owner_login || (!anonymous ? String(userLoginRaw || '') : ''),
      likes: Math.max(0, Number(merged.likes) || 0),
      views: Math.max(0, Number(merged.views ?? merged.view_count) || 0),
      commentsCount: Math.max(0, Number(merged.comments_count) || 0),
      donationsTotal: Math.max(0, Number(merged.donations_total) || 0),
      status: merged.status || 'approved',
      createdAt: merged.created_at || merged.date || null,
      isDemo: id.startsWith('local_demo_'),
      isLocal: id.startsWith('local_'),
      _profile: merged._profile || null,
    };
  }

  function updateFailureMeta(id, patch) {
    failureMeta[id] = { ...(failureMeta[id] || {}), ...patch };
    storage.set(KEYS.failureMeta, failureMeta);
  }

  function getAuthorInfo(f) {
    if (f.anonymous && !isOwner(f)) {
      return { hidden: true, name: 'Автор скрыт', role: '', login: '', openToWork: false, avatarUrl: '', avatarEmoji: '' };
    }
    const localCareer = isOwner(f) ? loadCareerProfile() : {};
    const cached = (f.userLogin && publicProfiles[f.userLogin]) || f._profile || {};
    const pick = (...vals) => vals.find((v) => typeof v === 'string' && v.trim())?.trim() || '';
    const name = pick(localCareer.displayName, cached.displayName, cached.display_name, !f.anonymous ? f.author : '', f.userLogin) || 'Участник';
    const specialization = pick(localCareer.specialization, cached.specialization);
    const grade = pick(localCareer.grade, cached.grade);
    const login = f.userLogin || (isOwner(f) ? currentUser?.login : '') || '';
    const openToWork = !f.anonymous && Boolean(localCareer.openToWork ?? cached.openToWork ?? cached.open_to_work);
    const rawAvatarUrl = localCareer.avatarUrl ?? cached.avatarUrl ?? cached.avatar_url ?? (isOwner(f) ? currentUser?.avatar_url : '') ?? '';
    const rawAvatarEmoji = localCareer.avatarEmoji ?? cached.avatarEmoji ?? cached.avatar_emoji ?? (isOwner(f) ? currentUser?.avatar_emoji : '') ?? '';
    const avatarUrl = normalizeAvatarUrl(rawAvatarUrl);
    return {
      hidden: false,
      name,
      role: [specialization, grade].filter(Boolean).join(' · '),
      specialization,
      grade,
      login,
      openToWork,
      avatarUrl,
      avatarEmoji: avatarUrl ? '' : normalizeAvatarEmoji(rawAvatarEmoji),
      github: normalizeUrl(localCareer.github || cached.github),
      telegram: telegramHandle(localCareer.telegram || cached.telegram),
      linkedin: normalizeUrl(localCareer.linkedin || cached.linkedin),
      resume: normalizeUrl(localCareer.resume || cached.resume),
    };
  }

  // === ИСТОЧНИКИ ДАННЫХ ===
  function baseFailureList() {
    if (remoteOnline) {
      const ids = new Set(remoteFailures.map((f) => String(f.id)));
      const localOnly = localFailures.filter((f) => !ids.has(String(f.id)) && !String(f.id).startsWith('local_demo_'));
      return [...remoteFailures, ...localOnly].map((f) => normalizeFailure(f));
    }
    const savedLocal = localFailures.filter((f) => !String(f.id).startsWith('local_demo_')).map((f) => normalizeFailure(f));
    return [...getDemoFailures().map((f) => normalizeFailure(f)), ...savedLocal];
  }

  function publicApprovedFailures() {
    return baseFailureList().filter((f) => f.status === 'approved');
  }

  function allVisibleForView(view = currentView) {
    const all = baseFailureList();
    if (view === 'mine') {
      if (!currentUser) return [];
      return all.filter((f) => isOwner(f));
    }
    const approved = all.filter((f) => f.status === 'approved');
    if (view === 'saved') {
      const saved = new Set(loadBookmarks());
      return approved.filter((f) => saved.has(String(f.id)));
    }
    return approved;
  }

  function findFailure(id) {
    const key = String(id);
    return baseFailureList().find((f) => String(f.id) === key) || null;
  }

  async function fetchRemote() {
    try {
      const data = await api('failures?select=*&status=eq.approved&order=created_at.desc&limit=200');
      remoteFailures = Array.isArray(data) ? data : [];
      remoteOnline = true;
      if (currentUser?.login) {
        try {
          const mine = await api(`failures?select=*&user_login=eq.${encodeURIComponent(currentUser.login)}&status=neq.approved&order=created_at.desc&limit=50`);
          if (Array.isArray(mine)) {
            const approvedIds = new Set(remoteFailures.map((f) => String(f.id)));
            remoteFailures = [...remoteFailures, ...mine.filter((f) => !approvedIds.has(String(f.id)))];
          }
        } catch { /* у таблицы может не быть поля user_login или прав на чужие черновики */ }
      }
    } catch {
      remoteOnline = false;
    }
  }

  async function fetchStats() {
    try {
      const data = await api('public_stats?select=*');
      statsCache = Array.isArray(data) ? data[0] || null : data;
    } catch { /* необязательная витрина */ }
  }

  const SAFE_USER_COLUMNS = 'login,created_at,bio,display_name,specialization,grade,github,telegram,linkedin,resume,open_to_work,avatar_url,avatar_emoji';

  function persistPublicProfiles() {
    const clean = {};
    for (const [login, profile] of Object.entries(publicProfiles)) {
      clean[login] = normalizeProfileRecord(profile);
    }
    storage.set(KEYS.publicProfiles, clean);
  }

  function normalizeProfileRecord(profile) {
    const p = stripSensitiveUser(profile) || {};
    const url = normalizeAvatarUrl(p.avatarUrl ?? p.avatar_url);
    const emoji = url ? '' : normalizeAvatarEmoji(p.avatarEmoji ?? p.avatar_emoji);
    return { ...p, avatarUrl: url, avatarEmoji: emoji, avatar_url: url || null, avatar_emoji: emoji || null };
  }

  const requestedProfiles = new Set();

  function mergeLocalUserProfile(login) {
    const local = storage.get(KEYS.localUsers, {})[login];
    if (!local) return null;
    publicProfiles[login] = normalizeProfileRecord({ ...(publicProfiles[login] || {}), ...local });
    return publicProfiles[login];
  }

  async function fetchSafeUsers(filterQuery) {
    try {
      return await api(`users?select=${SAFE_USER_COLUMNS}&${filterQuery}`);
    } catch (err) {
      if (!isSchemaError(err)) throw err;
      return api(`users?select=login,created_at,bio&${filterQuery}`);
    }
  }

  async function ensureAuthorProfile(login) {
    if (!login) return null;
    if (!remoteOnline) {
      return mergeLocalUserProfile(login) || publicProfiles[login] || null;
    }
    if (publicProfiles[login]?._loadedRemote) return publicProfiles[login];
    try {
      const rows = await fetchSafeUsers(`login=eq.${encodeURIComponent(login)}&limit=1`);
      requestedProfiles.add(login);
      const u = Array.isArray(rows) ? rows[0] : null;
      if (u && u.login) {
        publicProfiles[u.login] = { ...normalizeProfileRecord({ ...(publicProfiles[u.login] || {}), ...u }), _loadedRemote: true };
        persistPublicProfiles();
        return publicProfiles[u.login];
      }
    } catch { /* используем то, что уже есть на карточке */ }
    return publicProfiles[login] || null;
  }

  async function ensureProfilesForLogins(logins) {
    const unique = [...new Set(logins.filter(Boolean))];
    if (!unique.length) return false;
    if (!remoteOnline) {
      let changed = false;
      for (const login of unique) {
        if (requestedProfiles.has(`local:${login}`)) continue;
        requestedProfiles.add(`local:${login}`);
        if (mergeLocalUserProfile(login)) changed = true;
      }
      return changed;
    }
    const missing = unique.filter((login) => !publicProfiles[login]?._loadedRemote && !requestedProfiles.has(login));
    if (!missing.length) return false;
    const batch = missing.slice(0, 30);
    batch.forEach((login) => requestedProfiles.add(login));
    let changed = false;
    try {
      const inList = batch.map((l) => `"${String(l).replace(/["\\]/g, '')}"`).join(',');
      const rows = await fetchSafeUsers(`login=in.(${inList})&limit=30`);
      if (Array.isArray(rows)) {
        for (const raw of rows) {
          const u = normalizeProfileRecord(raw);
          if (u.login) {
            publicProfiles[u.login] = { ...normalizeProfileRecord({ ...(publicProfiles[u.login] || {}), ...u }), _loadedRemote: true };
            changed = true;
          }
        }
        if (changed) persistPublicProfiles();
      }
    } catch {
      batch.forEach((login) => requestedProfiles.delete(login));
    }
    return changed;
  }

  // === ТОСТЫ, ДИАЛОГИ, ФОКУС ===
  function showToast(message, type = 'success') {
    const container = $('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    const timer = setTimeout(() => {
      toastTimers.delete(timer);
      if (disposed || !toast.isConnected) return;
      toast.classList.add('removing');
      const removeTimer = setTimeout(() => { toastTimers.delete(removeTimer); toast.remove(); }, 260);
      toastTimers.add(removeTimer);
    }, 4200);
    toastTimers.add(timer);
  }

  function haptic(ms = 6) {
    try { if (window.matchMedia?.('(pointer: coarse)')?.matches) navigator.vibrate?.(ms); } catch { /* необязательная вибрация */ }
  }

  function isSplitDetail() {
    return detailMode === 'modal'
      && currentSection === 'failures'
      && !$('modal-overlay').hidden
      && window.innerWidth >= 1100;
  }

  function syncSplitMode() {
    const split = isSplitDetail();
    document.body.classList.toggle('tg-split', split);
    document.querySelectorAll('.failure-card[data-card-id]').forEach((card) => {
      const current = Boolean(activeDetailId) && card.dataset.cardId === String(activeDetailId) && !$('modal-overlay').hidden;
      card.classList.toggle('is-current', current);
    });
  }

  function syncBodyLock() {
    syncSplitMode();
    const onlySplitDetail = dialogStack.length > 0 && dialogStack.every((d) => d.id === 'modal-overlay') && isSplitDetail();
    const locked = (dialogStack.length > 0 && !onlySplitDetail) || $('sidebar').classList.contains('open') && window.innerWidth < 1024 || !$('photo-lightbox').hidden;
    document.body.style.overflow = locked ? 'hidden' : '';
  }

  function focusableIn(root) {
    return Array.from(root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      .filter((el) => !el.closest('[hidden]') && !el.disabled && el.getAttribute('aria-hidden') !== 'true');
  }

  function openDialog(id, trigger) {
    const el = $(id);
    if (!el) return;
    const existingIdx = dialogStack.findIndex((d) => d.id === id);
    if (existingIdx >= 0) dialogStack.splice(existingIdx, 1);
    dialogStack.push({ id, trigger: trigger || document.activeElement });
    el.hidden = false;
    syncBodyLock();
    const focusTarget = el.querySelector('[data-autofocus]') || el.querySelector('input:not([type="hidden"]):not([readonly]), textarea, select') || el.querySelector('.modal-close') || el.querySelector('button');
    const keepListFocus = id === 'modal-overlay' && isSplitDetail() && trigger && !el.contains(trigger);
    if (focusTarget && typeof focusTarget.focus === 'function' && !keepListFocus) {
      setTimeout(() => { if (!disposed && !el.hidden && el.isConnected) focusTarget.focus({ preventScroll: true }); }, 0);
    }
  }

  function closeDialog(id, { restoreFocus = true } = {}) {
    const el = $(id);
    const idx = dialogStack.findIndex((d) => d.id === id);
    const entry = idx >= 0 ? dialogStack[idx] : null;
    if (idx >= 0) dialogStack.splice(idx, 1);
    if (el) el.hidden = true;
    syncBodyLock();
    if (restoreFocus && entry?.trigger && entry.trigger.isConnected && typeof entry.trigger.focus === 'function') {
      entry.trigger.focus({ preventScroll: true });
    }
    if (id === 'modal-overlay' && detailMode === 'modal') {
      activeDetailId = null;
      detailMode = null;
      replyTarget = null;
    }
    if (id === 'modal-overlay') {
      $('modal-title').classList.add('sr-only');
      syncSplitMode();
    }
  }

  function topDialog() {
    return dialogStack.length ? $(dialogStack[dialogStack.length - 1].id) : null;
  }

  function askConfirm({ title, text, summaryHtml = '', confirmText = 'Подтвердить', cancelText = 'Отмена', danger = false }) {
    if (resolveConfirm) resolveConfirm(false);
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    const summary = $('confirm-summary');
    summary.innerHTML = summaryHtml;
    summary.hidden = !summaryHtml;
    const accept = $('confirm-accept');
    accept.textContent = confirmText;
    accept.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    $('confirm-cancel').textContent = cancelText;
    openDialog('confirm-overlay');
    setTimeout(() => $('confirm-cancel').focus({ preventScroll: true }), 0);
    return new Promise((resolve) => { resolveConfirm = resolve; });
  }

  function settleConfirm(result) {
    if (!resolveConfirm) return;
    const resolve = resolveConfirm;
    resolveConfirm = null;
    closeDialog('confirm-overlay');
    resolve(result);
  }

  // === ЛАЙКИ И ЗАКЛАДКИ (единая система реакций) ===
  function loadLikes() {
    return (storage.get(KEYS.likes, []) || []).map(String);
  }

  function isLiked(id) { return loadLikes().includes(String(id)); }

  function bookmarkStorageKey() { return `${KEYS.bookmarks}:${userKey()}`; }
  function loadBookmarks() { return (storage.get(bookmarkStorageKey(), []) || []).map(String); }
  function isBookmarked(id) { return loadBookmarks().includes(String(id)); }

  function toggleBookmark(id) {
    const key = String(id);
    const list = loadBookmarks();
    const idx = list.indexOf(key);
    const saved = idx < 0;
    if (saved) list.push(key); else list.splice(idx, 1);
    storage.set(bookmarkStorageKey(), list);
    showToast(saved ? 'Добавлено в избранное' : 'Убрано из избранного');
    if (saved) haptic(8);
    refreshOpenDetail();
    renderCards();
    return saved;
  }

  async function likeFailure(id) {
    const f = findFailure(id);
    if (!f) return;
    if (isLiked(id)) {
      showToast('Вы уже отметили этот урок полезным');
      return;
    }
    const likes = loadLikes();
    likes.push(String(id));
    storage.set(KEYS.likes, likes);
    f.likes += 1;
    haptic(8);
    updateFailureMeta(f.id, { likes: f.likes });

    const localItem = localFailures.find((x) => String(x.id) === f.id);
    if (localItem) { localItem.likes = f.likes; storage.set(KEYS.localFailures, localFailures); }
    const remoteItem = remoteFailures.find((x) => String(x.id) === f.id);
    if (remoteItem) remoteItem.likes = f.likes;

    if (isRemoteId(f.id) && remoteOnline) {
      try {
        const data = await api('rpc/like_failure', { method: 'POST', body: JSON.stringify({ failure_id: isUuid(f.id) ? f.id : Number(f.id) || f.id }) });
        if (typeof data === 'number') {
          f.likes = data;
          if (remoteItem) remoteItem.likes = data;
          updateFailureMeta(f.id, { likes: data });
        }
      } catch { /* реакция уже сохранена локально */ }
    }
    showToast('Урок отмечен как полезный ❤️');
    refreshOpenDetail();
    renderCards();
  }

  function isUuid(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value));
  }

  // === ПРОСМОТРЫ ===
  function trackView(id) {
    const key = `krashtest_viewed:${id}`;
    let seen = false;
    try { seen = Boolean(window.sessionStorage.getItem(key)); if (!seen) window.sessionStorage.setItem(key, '1'); } catch { seen = memoryStore.has(key); memoryStore.set(key, true); }
    if (seen) return;
    const f = findFailure(id);
    if (!f) return;
    f.views += 1;
    updateFailureMeta(f.id, { views: f.views });
    if (isRemoteId(f.id) && remoteOnline) {
      const rpcId = isUuid(f.id) ? f.id : (/^\d+$/.test(f.id) ? Number(f.id) : null);
      if (rpcId !== null) {
        api('rpc/increment_failure_views', { method: 'POST', body: JSON.stringify({ p_failure_id: String(rpcId) }) })
          .then((count) => {
            if (typeof count === 'number' && count > f.views) {
              f.views = count;
              updateFailureMeta(f.id, { views: count });
              refreshOpenDetail();
            }
          })
          .catch(() => {
            const queryId = isUuid(f.id) ? f.id : String(rpcId);
            api(`failures?id=eq.${encodeURIComponent(queryId)}`, { method: 'PATCH', body: JSON.stringify({ views: f.views }) })
              .catch(() => { /* если колонки views нет — счётчик живёт локально */ });
          });
      }
    }
  }

  // === КАРТОЧКИ МУЗЕЯ ===
  function failureCardHtml(f, { preview = false } = {}) {
    const liked = !preview && isLiked(f.id);
    const saved = !preview && isBookmarked(f.id);
    const author = getAuthorInfo(f);
    const excerpt = f.context || f.decision || f.lesson;
    const statusBadge = f.status === 'pending'
      ? '<span class="status-tag">На проверке</span>'
      : (f.status === 'draft' ? '<span class="status-tag draft">Черновик</span>' : '');

    return `<article class="failure-card" role="listitem" data-card-id="${escapeHtml(f.id)}"${preview ? '' : ' tabindex="0" aria-label="Открыть историю: ' + escapeHtml(f.title) + '"'}>
      <div class="failure-card-header">
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">${categoryTagHtml(f.category)}${statusBadge}</div>
        ${f.createdAt ? `<span class="failure-card-date">${escapeHtml(formatDateShort(f.createdAt))}</span>` : ''}
      </div>
      <h3 class="failure-card-title">${escapeHtml(f.title)}</h3>
      ${excerpt ? `<p class="failure-card-desc">${escapeHtml(excerpt)}</p>` : ''}
      ${f.lesson ? `<div class="card-lesson-preview"><strong>Урок:</strong> ${escapeHtml(f.lesson)}</div>` : ''}
      ${tagChipsHtml(f.tags, { interactive: !preview, active: activeTag })}
      ${f.photos.length ? `<div class="card-photos">${f.photos.slice(0, 3).map((src, i) => `<img class="card-photo" src="${escapeHtml(src)}" alt="Фото ${i + 1} к истории" loading="lazy"${preview ? '' : ` data-action="photo" data-id="${escapeHtml(f.id)}" data-index="${i}"`}>`).join('')}</div>` : ''}
      <div class="failure-card-footer">
        ${author.hidden || !author.login || preview
          ? `<span class="card-author-btn" style="cursor:default">${avatarHtml(author, 'mini-avatar')}<span class="card-author-name">${escapeHtml(author.name)}</span></span>`
          : `<button type="button" class="card-author-btn" data-action="open-profile" data-login="${escapeHtml(author.login)}">${avatarHtml(author, 'mini-avatar')}<span class="card-author-name">${escapeHtml(author.name)}</span></button>`}
        <div class="card-metrics">
          <span title="Просмотры">👁 ${formatNumber(f.views)}</span>
          ${preview
            ? `<span class="card-icon-btn">🤍 0</span><span class="card-icon-btn">☆</span><span class="card-icon-btn">↗</span>`
            : `<button type="button" class="card-icon-btn${liked ? ' is-active' : ''}" data-action="like" data-id="${escapeHtml(f.id)}" aria-pressed="${liked}" aria-label="Полезный урок">${liked ? '❤️' : '🤍'} ${formatNumber(f.likes)}</button>
               <button type="button" class="card-icon-btn${saved ? ' is-saved' : ''}" data-action="bookmark" data-id="${escapeHtml(f.id)}" aria-pressed="${saved}" aria-label="${saved ? 'Убрать из избранного' : 'В избранное'}">${saved ? '⭐' : '☆'}</button>
               <button type="button" class="card-icon-btn" data-action="share" data-id="${escapeHtml(f.id)}" aria-label="Поделиться">↗</button>`}
        </div>
      </div>
    </article>`;
  }

  function popularityScore(f) {
    return (f.likes * 5) + (f.commentsCount * 3) + Math.min(f.views, 500) * 0.2;
  }

  function sortFailures(list) {
    return [...list].sort((a, b) => {
      if (sortMode === 'popular') return popularityScore(b) - popularityScore(a) || dateValue(b) - dateValue(a);
      if (sortMode === 'likes') return b.likes - a.likes || b.views - a.views;
      if (sortMode === 'views') return b.views - a.views || b.likes - a.likes;
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (b.status === 'pending' && a.status !== 'pending') return 1;
      return dateValue(b) - dateValue(a);
    });
  }

  function dateValue(f) {
    return toValidDate(f.createdAt)?.getTime() || 0;
  }

  function getFilteredFailures() {
    let list = allVisibleForView();
    if (currentFilter !== 'all') list = list.filter((f) => f.category === currentFilter);
    if (activeTag) list = list.filter((f) => f.tags.includes(activeTag));
    const q = searchQuery.trim().toLowerCase().replace(/^#/, '');
    if (q) {
      list = list.filter((f) => [f.title, f.context, f.decision, f.outcome, f.lesson, f.author, ...f.tags.map((t) => `#${t}`), ...f.tags]
        .some((v) => String(v || '').toLowerCase().includes(q)));
    }
    return sortFailures(list);
  }

  function renderCards() {
    const grid = $('failures-grid');
    const filtered = getFilteredFailures();
    const toShow = filtered.slice(0, visibleCount);
    const hasFilters = Boolean(searchQuery.trim() || activeTag || currentFilter !== 'all');
    const empty = $('empty-state');
    const emptySearch = $('empty-search');

    grid.innerHTML = toShow.map((f) => failureCardHtml(f)).join('');
    syncSplitMode();
    $('load-more').hidden = toShow.length >= filtered.length;

    if (filtered.length === 0) {
      if (hasFilters) {
        empty.hidden = true;
        emptySearch.hidden = false;
      } else {
        emptySearch.hidden = true;
        empty.hidden = false;
        if (currentView === 'saved') {
          $('empty-title').textContent = 'В избранном пока пусто';
          $('empty-desc').textContent = 'Нажимайте ⭐ на карточке или внутри истории, чтобы собрать свою подборку полезных уроков.';
          empty.querySelector('[data-open-submit]').hidden = true;
          ensureEmptyMuseumButton(empty);
        } else if (currentView === 'mine' && !currentUser) {
          $('empty-title').textContent = 'Войдите, чтобы увидеть свои провалы и черновики';
          $('empty-desc').textContent = 'Здесь будут истории на модерации, опубликованные разборы и сохранённый черновик.';
          empty.querySelector('[data-open-submit]').hidden = true;
          ensureEmptyMuseumButton(empty, { auth: true });
        } else if (currentView === 'mine') {
          $('empty-title').textContent = 'У вас пока нет разборов';
          $('empty-desc').textContent = 'Начните с одного случая — форма займёт два коротких шага, а черновик сохранится автоматически.';
          empty.querySelector('[data-open-submit]').hidden = false;
          removeExtraEmptyButton(empty);
        } else {
          $('empty-title').textContent = 'Здесь пока тихо — добавь первый разбор';
          $('empty-desc').textContent = 'Пара минут на честный разбор сегодня сэкономит чужие нервы завтра.';
          empty.querySelector('[data-open-submit]').hidden = false;
          removeExtraEmptyButton(empty);
        }
      }
    } else {
      empty.hidden = true;
      emptySearch.hidden = true;
    }

    const approved = publicApprovedFailures();
    renderExhibitDay(approved);
    renderTopFailure(approved);
    renderPopularTags(approved);
    renderTagFilterBar();
    updateStats(approved);

    const authorLogins = toShow.filter((f) => !f.anonymous && f.userLogin && !isOwner(f)).map((f) => f.userLogin);
    if (authorLogins.length) {
      ensureProfilesForLogins(authorLogins).then((changed) => {
        if (changed && !disposed && currentSection === 'failures') renderCards();
      });
    }
  }

  function ensureEmptyMuseumButton(empty, { auth = false } = {}) {
    removeExtraEmptyButton(empty);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline';
    btn.dataset.extraEmpty = '1';
    if (auth) {
      btn.textContent = 'Войти / Зарегистрироваться';
      btn.dataset.action = 'open-auth';
    } else {
      btn.textContent = 'Перейти в музей';
      btn.dataset.action = 'show-all-failures';
    }
    empty.appendChild(btn);
  }

  function removeExtraEmptyButton(empty) {
    empty.querySelector('[data-extra-empty]')?.remove();
  }

  function renderPopularTags(source) {
    const counts = new Map();
    for (const f of source) for (const t of f.tags) counts.set(t, (counts.get(t) || 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t);
    $('popular-tags').innerHTML = top.length
      ? `<span class="sub-label" style="margin:0">Темы:</span>${tagChipsHtml(top, { active: activeTag })}`
      : '';
  }

  function renderTagFilterBar() {
    const bar = $('tag-filter-bar');
    if (!activeTag) { bar.hidden = true; return; }
    bar.hidden = false;
    $('active-tag-chip').innerHTML = `<button type="button" class="tag-chip is-active" data-action="filter-tag" data-tag="${escapeHtml(activeTag)}">#${escapeHtml(activeTag)} ×</button>`;
  }

  function resetFilters() {
    currentFilter = 'all';
    activeTag = '';
    searchQuery = '';
    visibleCount = PAGE_SIZE;
    $('museum-search').value = '';
    document.querySelectorAll('.filter-btn').forEach((b) => {
      const active = b.dataset.filter === 'all';
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    renderCards();
  }

  function setFilterTag(tag) {
    activeTag = activeTag === tag ? '' : tag;
    visibleCount = PAGE_SIZE;
    switchSection('failures');
    renderCards();
  }

  function updateStats(source = publicApprovedFailures()) {
    const s = statsCache || {};
    $('stat-total').textContent = formatNumber(s.total_failures ?? s.total ?? source.length);
    const authors = new Set(source.filter((f) => !f.anonymous).map((f) => f.userLogin || f.author)).size;
    $('stat-authors').textContent = formatNumber(s.total_authors ?? s.authors ?? authors);
    const localLessons = source.reduce((sum, f) => sum + (f.likes || 0), 0);
    const remoteLessons = Number(s.total_likes ?? s.useful_lessons);
    $('stat-lessons').textContent = formatNumber(Number.isFinite(remoteLessons) && remoteLessons > 0 ? remoteLessons : localLessons);
  }

  function renderTopFailure(source) {
    const box = $('weekly-feature');
    const empty = $('weekly-empty');
    const top = sortByUseful(source)[0];
    if (!top) {
      box.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    const author = getAuthorInfo(top);
    box.innerHTML = `<article class="feature-card">
      <div>
        <div class="story-meta">
          ${categoryTagHtml(top.category)}
          <span class="meta-item">📅 ${escapeHtml(formatDate(top.createdAt) || 'Недавно')}</span>
          <span class="meta-item">👁 ${formatNumber(top.views)}</span>
          <span class="meta-item">⏱ ${readingMinutes(top)} мин</span>
          <span class="meta-item">❤️ ${formatNumber(top.likes)}</span>
        </div>
        <h3 class="feature-title"><button type="button" data-action="open-detail" data-id="${escapeHtml(top.id)}">${escapeHtml(top.title)}</button></h3>
        <p class="feature-context">${escapeHtml(top.context)}</p>
        ${tagChipsHtml(top.tags)}
        <div class="feature-actions">
          <button type="button" class="btn btn-primary" data-action="open-detail" data-id="${escapeHtml(top.id)}">Читать разбор</button>
          <button type="button" class="btn btn-outline" data-action="open-full" data-id="${escapeHtml(top.id)}">Открыть страницу ↗</button>
        </div>
        <p class="field-hint" style="margin-top:14px">${author.hidden ? 'Автор скрыт' : `Разбор: ${escapeHtml(author.name)}${author.role ? ` · ${escapeHtml(author.role)}` : ''}`}</p>
      </div>
      <div class="feature-lesson">
        <span class="lesson-kicker">04 · Главный урок</span>
        <blockquote>«${escapeHtml(top.lesson)}»</blockquote>
      </div>
    </article>`;
  }

  function sortByUseful(list) {
    return [...list].sort((a, b) => b.likes - a.likes || b.views - a.views || dateValue(b) - dateValue(a));
  }

  function renderExhibitDay(source) {
    const box = $('exhibit-day');
    const top = sortByUseful(source)[0];
    if (!top || currentView !== 'all') { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = `<div class="exhibit-day-top">
        <span class="eyebrow" style="margin:0">🏆 Экспонат дня
          <button type="button" class="hint-tip" data-tooltip="Экспонат дня — история с наибольшим числом отметок «Полезный урок». Нажмите, чтобы открыть быстрый просмотр." aria-label="Что такое экспонат дня?">?</button>
        </span>
        <span class="story-meta"><span>❤️ ${formatNumber(top.likes)}</span><span>👁 ${formatNumber(top.views)}</span><span>⏱ ${readingMinutes(top)} мин</span></span>
      </div>
      <button type="button" class="link-btn align-left" style="text-decoration:none;color:inherit" data-action="open-detail" data-id="${escapeHtml(top.id)}">
        <div class="exhibit-day-title">${escapeHtml(top.title)}</div>
        <p class="exhibit-day-desc"><strong style="color:var(--success)">Урок:</strong> ${escapeHtml(top.lesson || top.context)}</p>
      </button>`;
  }

  // === ЭКРАН ПРОВАЛА (модалка и /fail/:id) ===
  function captureDetailFormState() {
    const container = detailContainer();
    if (!container) return null;
    const textarea = container.querySelector('[data-comment-input]');
    const anon = container.querySelector('[data-comment-anon]');
    const customTip = container.querySelector('[data-tip-custom]');
    return {
      text: textarea ? textarea.value : '',
      anon: anon ? anon.checked : false,
      customTip: customTip ? customTip.value : '',
      focused: document.activeElement === textarea,
    };
  }

  function restoreDetailFormState(state) {
    if (!state) return;
    const container = detailContainer();
    if (!container) return;
    const textarea = container.querySelector('[data-comment-input]');
    const anon = container.querySelector('[data-comment-anon]');
    const customTip = container.querySelector('[data-tip-custom]');
    if (textarea && state.text) textarea.value = state.text;
    if (anon && state.anon) { anon.checked = true; updateCommentIdentityPreview(container); }
    if (customTip && state.customTip) customTip.value = state.customTip;
    if (state.focused && textarea) textarea.focus({ preventScroll: true });
  }

  function detailContainer() {
    if (detailMode === 'modal' && !$('modal-overlay').hidden) return $('modal-content');
    if (detailMode === 'page' && !$('section-fail').hidden) return $('fail-page-body');
    return null;
  }

  function storyBlocksHtml(f) {
    const blocks = [];
    if (f.context) blocks.push({ title: 'Контекст', text: f.context });
    if (f.decision) blocks.push({ title: 'Моё решение', text: f.decision });
    if (f.outcome) blocks.push({ title: 'Итог', text: f.outcome });

    const hasFullStructure = Boolean(f.decision || f.outcome);
    const mainHtml = blocks.map((b, i) => {
      const num = hasFullStructure ? (b.title === 'Контекст' ? '01' : b.title === 'Моё решение' ? '02' : '03') : String(i + 1).padStart(2, '0');
      return `<section class="story-block">
        <div class="story-block-head"><span class="story-block-num">${num}</span><h2 class="story-block-title">${escapeHtml(b.title)}</h2></div>
        <p class="story-block-text">${escapeHtml(b.text)}</p>
      </section>`;
    }).join('');

    const lessonNum = hasFullStructure || !blocks.length ? '04' : String(blocks.length + 1).padStart(2, '0');
    const lessonHtml = f.lesson ? `<section class="lesson-card" aria-label="Главный урок">
      <div class="story-block-head"><span class="story-block-num">${lessonNum}</span><h2 class="story-block-title">Главный урок</h2></div>
      <blockquote class="lesson-quote">${escapeHtml(f.lesson)}</blockquote>
    </section>` : '';

    return `<div class="story-blocks">${mainHtml}${lessonHtml}</div>`;
  }

  function friendButtonState(targetLogin) {
    if (!targetLogin || (currentUser && targetLogin === currentUser.login)) return { kind: 'none' };
    const all = [...(storage.get(KEYS.localFriends, []) || []), ...(friendRemoteCache || [])];
    const myLogin = currentUser?.login;
    if (!myLogin) return { kind: 'can_add' };
    const outgoing = all.find((r) => r.user_login === myLogin && r.friend_login === targetLogin);
    const incoming = all.find((r) => r.user_login === targetLogin && r.friend_login === myLogin);
    if (outgoing?.status === 'accepted' || incoming?.status === 'accepted') return { kind: 'friends' };
    if (outgoing?.status === 'pending') return { kind: 'outgoing' };
    if (incoming?.status === 'pending') return { kind: 'incoming', id: incoming.id };
    return { kind: 'can_add' };
  }

  let friendRemoteCache = [];

  function friendActionButtonHtml(targetLogin, sizeClass = 'btn-sm') {
    const state = friendButtonState(targetLogin);
    if (state.kind === 'none') return '';
    if (state.kind === 'friends') return `<button type="button" class="btn btn-outline ${sizeClass}" disabled>✓ Вы друзья</button>`;
    if (state.kind === 'outgoing') return `<button type="button" class="btn btn-outline ${sizeClass}" disabled>Заявка отправлена</button>`;
    if (state.kind === 'incoming') return `<button type="button" class="btn btn-primary ${sizeClass}" data-action="accept-friend" data-request-id="${escapeHtml(state.id)}" data-login="${escapeHtml(targetLogin)}">Принять заявку</button>`;
    return `<button type="button" class="btn btn-outline ${sizeClass}" data-action="add-friend" data-login="${escapeHtml(targetLogin)}">＋ Добавить в друзья</button>`;
  }

  function authorCardHtml(f) {
    const a = getAuthorInfo(f);
    if (a.hidden) {
      return `<div class="author-card">
        <div class="author-main">
          <span class="avatar avatar-hidden" aria-hidden="true">?</span>
          <div><div class="author-name">Автор скрыт</div><div class="author-role">Имя, профиль и компания скрыты по выбору автора</div></div>
        </div>
      </div>`;
    }
    const roleLine = [escapeHtml(a.role), a.openToWork ? '<span class="open-badge">Открыт(а) к предложениям</span>' : ''].filter(Boolean).join(' · ');
    return `<div class="author-card">
      <div class="author-main">
        ${a.login
          ? `<button type="button" class="author-profile-btn" data-action="open-profile" data-login="${escapeHtml(a.login)}">
              ${avatarHtml(a, 'avatar')}
              <span><span class="author-name">${escapeHtml(a.name)}</span><span class="author-role" style="display:block">${roleLine || `@${escapeHtml(a.login)}`}</span></span>
            </button>`
          : `<span class="author-profile-btn" style="cursor:default">${avatarHtml(a, 'avatar')}<span><span class="author-name">${escapeHtml(a.name)}</span></span></span>`}
      </div>
      <div class="author-actions">
        ${a.openToWork ? `<button type="button" class="btn btn-primary btn-sm" data-action="offer-job" data-login="${escapeHtml(a.login)}" data-failure-id="${escapeHtml(f.id)}">💼 Предложить работу</button>` : ''}
        ${friendActionButtonHtml(a.login)}
      </div>
    </div>`;
  }

  function supportBlockHtml(f) {
    const balance = Number(currentUser?.balance) || 0;
    if (isOwner(f)) {
      return `<section class="support-card" aria-label="Поддержка автора">
        <div class="support-head">
          <h2 class="support-title">🌾 Поддержка от читателей
            <button type="button" class="hint-tip" data-tooltip="Грабли — внутренняя благодарность читателей за честный разбор. Комментарии отправляются отдельно и бесплатно." aria-label="Что такое Грабли?">?</button>
          </h2>
        </div>
        <p class="support-desc" style="margin:0">Читатели подарили за эту историю: <strong style="color:var(--accent)">${formatNumber(f.donationsTotal)} Граблей</strong>. Свою историю поддержать нельзя.</p>
      </section>`;
    }

    const hasRecipient = Boolean(f.userId || f.userLogin) || !remoteOnline;
    return `<section class="support-card" aria-label="Поддержать автора Граблями">
      <div class="support-head">
        <h2 class="support-title">🌾 Поддержать автора за честность
          <button type="button" class="hint-tip" data-tooltip="Грабли — внутренняя валюта КРАШТЕСТА. Перевод списывается только после отдельного подтверждения и никогда не привязан к кнопке отправки комментария." aria-label="Как работает поддержка Граблями?">?</button>
        </h2>
        <span class="support-balance">Ваш баланс: <strong>${currentUser ? formatNumber(balance) : '—'}</strong> 🌾</span>
      </div>
      <p class="support-desc">Скажите спасибо за разбор, который сберёг ваше время. Это отдельное действие — комментарий не отправляется.</p>
      ${!hasRecipient
        ? '<p class="field-hint">У этой истории не привязан аккаунт автора, поэтому перевод недоступен — ваши Грабли в безопасности.</p>'
        : `<div class="tip-amounts" role="group" aria-label="Сумма поддержки">
            ${[10, 25, 50, 100].map((n) => `<button type="button" class="tip-preset${selectedTipAmount === n ? ' is-selected' : ''}" data-action="tip-preset" data-amount="${n}" aria-pressed="${selectedTipAmount === n}">${n}</button>`).join('')}
          </div>
          <div class="tip-controls">
            <div class="tip-custom-wrap">
              <input type="number" class="form-input" min="1" max="${Math.max(1, balance)}" step="1" inputmode="numeric" value="${selectedTipAmount}" data-tip-custom aria-label="Сумма Граблей">
              <span class="tip-custom-unit">🌾</span>
            </div>
            <button type="button" class="btn btn-primary" data-action="tip-send" data-id="${escapeHtml(f.id)}"${donationBusy ? ' disabled' : ''}>Подарить Грабли</button>
          </div>
          <p class="field-hint" data-tip-error></p>`}
    </section>`;
  }

  function commentsBlockHtml(f) {
    const count = detailComments.length;
    return `<section class="comments-block" aria-label="Комментарии">
      <div class="comments-head">
        <h2 class="comments-title">Комментарии <span class="comments-count">${count}</span></h2>
      </div>
      <div class="comments-list" data-comments-list>
        ${commentsTreeHtml(f)}
      </div>
      ${currentUser ? `<form class="comment-form tg-composer" data-comment-form data-id="${escapeHtml(f.id)}">
          ${replyTarget ? `<div class="reply-banner"><span class="reply-banner-icon" aria-hidden="true">↩</span><span>Ответ для <strong>${escapeHtml(replyTarget.author)}</strong></span><button type="button" data-action="cancel-reply" aria-label="Отменить ответ">×</button></div>` : ''}
          <div class="comment-identity-row">
            <span>От имени: <strong data-comment-identity>${escapeHtml(currentDisplayName())}</strong></span>
            <label class="checkbox-inline"><input type="checkbox" data-comment-anon> Анонимно</label>
          </div>
          <label class="form-label tg-composer-label">Ваш комментарий
            <div class="tg-composer-row">
              <textarea class="form-textarea tg-composer-input" rows="1" data-comment-input required></textarea>
              <button type="submit" class="tg-send-btn" data-comment-send disabled aria-label="Отправить комментарий" title="Отправить (Enter или Ctrl+Enter)">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M12 5l7 7-7 7"/></svg>
              </button>
            </div>
          </label>
          <div class="tg-composer-foot"><span>Enter — отправить · Shift+Enter — перенос строки</span></div>
        </form>`
        : `<div class="comment-guest-box"><span>Войдите, чтобы обсудить разбор — имя подставится из профиля.</span><button type="button" class="btn btn-primary btn-sm" data-action="open-auth">Войти</button></div>`}
    </section>`;
  }

  function autoGrowTextarea(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(Math.max(ta.scrollHeight || 44, 44), 150)}px`;
  }

  function updateComposerState(ta) {
    if (!ta) return;
    const form = ta.closest('[data-comment-form]');
    const send = form?.querySelector('[data-comment-send]');
    if (send && !form.dataset.sending) send.disabled = ta.value.trim().length < 1;
  }

  function syncCommentComposer(scope = document) {
    scope.querySelectorAll('[data-comment-input]').forEach((ta) => {
      autoGrowTextarea(ta);
      updateComposerState(ta);
    });
  }

  function formatCommentTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) return formatTimeShort(iso) || d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return 'вчера';
    return formatDateShort(iso) || formatDate(iso);
  }

  function commentIsStoryAuthor(c, f) {
    if (c.anonymous || f.anonymous) {
      return Boolean(currentUser && isOwner(f) && c.isOwn && !c.anonymous);
    }
    if (c.userId && f.userId && String(c.userId) === String(f.userId)) return true;
    if (c.userLogin && f.userLogin && c.userLogin === f.userLogin) return true;
    return Boolean(c.author && f.author && c.author === f.author && c.author !== 'Участник' && c.author !== 'Анонимно');
  }

  function normalizeComment(raw) {
    const id = String(raw.id);
    const meta = commentMeta[id] || {};
    const merged = { ...raw, ...meta };
    const anonymous = Boolean(merged.anonymous) || String(merged.author || '') === 'Анонимно';
    const isOwn = Boolean(currentUser && (
      (merged.user_id && String(merged.user_id) === String(currentUser.id)) ||
      (!anonymous && merged.user_login && merged.user_login === currentUser.login) ||
      (!anonymous && merged.author && merged.author === currentUser.login)
    ));
    return {
      id,
      failureId: String(merged.failure_id),
      author: anonymous ? 'Анонимно' : String(merged.author || merged.user_login || 'Участник'),
      userLogin: anonymous ? '' : String(merged.user_login || ''),
      userId: merged.user_id || null,
      anonymous,
      text: String(merged.text || ''),
      parentId: merged.parent_id ? String(merged.parent_id) : null,
      likes: Math.max(0, Number(merged.likes) || 0),
      createdAt: merged.created_at || null,
      isOwn,
    };
  }

  function commentAvatarPerson(c) {
    if (c.anonymous) return { name: 'Анонимно', login: '' };
    if (c.isOwn && currentUser) return getCurrentAvatarPerson();
    const p = (c.userLogin && publicProfiles[c.userLogin]) || {};
    return {
      name: p.displayName || p.display_name || c.author,
      login: c.userLogin || c.author,
      avatarUrl: p.avatarUrl ?? p.avatar_url ?? '',
      avatarEmoji: p.avatarEmoji ?? p.avatar_emoji ?? '',
    };
  }

  function commentItemHtml(c, f, isReply = false) {
    const isAuthor = commentIsStoryAuthor(c, f);
    const liked = (storage.get(KEYS.commentLikes, []) || []).map(String).includes(c.id);
    const cp = avatarParts(commentAvatarPerson(c));
    const avatarTag = c.userLogin ? 'button' : 'span';
    const avatarAttrs = c.userLogin
      ? ` type="button" data-action="open-profile" data-login="${escapeHtml(c.userLogin)}" aria-label="Профиль ${escapeHtml(c.author)}"`
      : ' aria-hidden="true"';
    const commentAvatar = `<${avatarTag}${avatarAttrs} class="mini-avatar comment-avatar${cp.url ? ' has-image' : ''}" style="--avatar-hue:${cp.hue}">${avatarInnerHtml(cp)}</${avatarTag}>`;
    const parent = isReply && c.parentId ? detailComments.find((p) => p.id === c.parentId) : null;
    const quoteHtml = parent ? `<blockquote class="comment-quote"><strong>${escapeHtml(parent.author)}</strong><span>${escapeHtml(truncate(parent.text, 96))}</span></blockquote>` : '';
    return `<article class="comment-item" data-comment-id="${escapeHtml(c.id)}" style="--avatar-hue:${cp.hue}">
      ${commentAvatar}
      <div class="comment-bubble${c.isOwn ? ' is-own' : ''}">
        <div class="comment-head">
          <div class="comment-author-wrap">
            ${c.userLogin
              ? `<button type="button" class="comment-author" data-action="open-profile" data-login="${escapeHtml(c.userLogin)}">${escapeHtml(c.author)}</button>`
              : `<span class="comment-author">${escapeHtml(c.author)}</span>`}
            ${isAuthor ? '<span class="author-badge">Автор</span>' : ''}
          </div>
        </div>
        ${quoteHtml}
        <p class="comment-text">${escapeHtml(c.text)}</p>
        <div class="comment-actions">
          ${currentUser ? `<button type="button" class="comment-action-btn" data-action="reply-comment" data-comment-id="${escapeHtml(c.id)}" data-author="${escapeHtml(c.author)}"${isReply ? ` data-root-id="${escapeHtml(c.parentId || c.id)}"` : ''}>↩ Ответить</button>` : ''}
          <button type="button" class="comment-action-btn comment-like-pill${liked ? ' is-active' : ''}" data-action="like-comment" data-comment-id="${escapeHtml(c.id)}" aria-pressed="${liked}">${liked ? '❤️' : '🤍'} <span>${formatNumber(c.likes)}</span></button>
          <time class="comment-time"${c.createdAt ? ` datetime="${escapeHtml(c.createdAt)}"` : ''} title="${escapeHtml(formatDateTime(c.createdAt))}">${escapeHtml(formatCommentTime(c.createdAt))}</time>
        </div>
      </div>
    </article>`;
  }

  function commentsTreeHtml(f) {
    if (!dataReady && !detailComments.length) return '<p class="comment-empty">Загрузка комментариев…</p>';
    if (!detailComments.length) return '<p class="comment-empty">Комментариев пока нет — задайте первый вопрос или поделитесь похожим опытом.</p>';
    const roots = detailComments.filter((c) => !c.parentId || !detailComments.some((p) => p.id === c.parentId));
    return roots.map((root) => {
      const replies = detailComments.filter((c) => c.parentId === root.id);
      return `<div>${commentItemHtml(root, f)}${replies.length ? `<div class="comment-replies">${replies.map((r) => commentItemHtml(r, f, true)).join('')}</div>` : ''}</div>`;
    }).join('');
  }

  function detailHtml(f, { fullPage = false } = {}) {
    const liked = isLiked(f.id);
    const saved = isBookmarked(f.id);
    const owner = isOwner(f);
    const TitleTag = fullPage ? 'h1' : 'h3';

    return `<article class="story-article" data-detail-id="${escapeHtml(f.id)}">
      <div class="story-top-row">
        <div class="story-meta">
          ${categoryTagHtml(f.category)}
          ${f.status === 'pending' ? '<span class="status-tag">На проверке</span>' : ''}
          ${f.createdAt ? `<time class="meta-item" datetime="${escapeHtml(f.createdAt)}">📅 ${escapeHtml(formatDate(f.createdAt))}</time>` : ''}
          <span class="meta-item" title="Просмотры">👁 ${formatNumber(f.views)}</span>
          <span class="meta-item" title="Примерное время чтения">⏱ ${readingMinutes(f)} мин чтения</span>
        </div>
        <div class="more-menu-wrap">
          <button type="button" class="more-btn" data-action="toggle-more" aria-label="Действия с историей" aria-expanded="false">⋯</button>
          <div class="more-menu" data-more-menu hidden>
            ${!fullPage ? `<button type="button" data-action="open-full" data-id="${escapeHtml(f.id)}">↗ Открыть полностью</button>` : ''}
            <button type="button" data-action="copy-story-link" data-id="${escapeHtml(f.id)}">⧉ Скопировать ссылку</button>
            ${owner
              ? `<button type="button" data-action="edit-failure" data-id="${escapeHtml(f.id)}">✎ Редактировать</button>
                 <button type="button" class="danger" data-action="delete-failure" data-id="${escapeHtml(f.id)}">🗑 Удалить историю</button>`
              : `<button type="button" class="danger" data-action="report" data-id="${escapeHtml(f.id)}">🚩 Пожаловаться</button>`}
          </div>
        </div>
      </div>

      <${TitleTag} class="story-title">${escapeHtml(f.title)}</${TitleTag}>
      ${tagChipsHtml(f.tags)}
      ${storyBlocksHtml(f)}

      ${f.photos.length ? `<div class="detail-gallery">
        <h2 class="detail-gallery-title">Приложенные материалы · ${f.photos.length}</h2>
        <div class="detail-photos">${f.photos.map((src, i) => `<button type="button" data-action="photo" data-id="${escapeHtml(f.id)}" data-index="${i}" aria-label="Открыть фото ${i + 1}"><img src="${escapeHtml(src)}" alt="Фото ${i + 1} к истории" loading="lazy"></button>`).join('')}</div>
      </div>` : ''}

      <div class="action-bar" role="group" aria-label="Реакции и действия">
        <button type="button" class="action-btn${liked ? ' is-liked' : ''}" data-action="like" data-id="${escapeHtml(f.id)}" aria-pressed="${liked}">
          <span aria-hidden="true">${liked ? '❤️' : '🤍'}</span> Полезный урок <span class="action-count">${formatNumber(f.likes)}</span>
        </button>
        <button type="button" class="action-btn${saved ? ' is-saved' : ''}" data-action="bookmark" data-id="${escapeHtml(f.id)}" aria-pressed="${saved}">
          <span aria-hidden="true">${saved ? '⭐' : '☆'}</span> ${saved ? 'В избранном' : 'В избранное'}
        </button>
        <button type="button" class="action-btn" data-action="share" data-id="${escapeHtml(f.id)}">
          <span aria-hidden="true">↗</span> Поделиться
        </button>
      </div>

      ${authorCardHtml(f)}
      ${owner ? `<div class="owner-actions">
        ${f.anonymous ? `<button type="button" class="btn btn-outline btn-sm" data-action="reveal-author" data-id="${escapeHtml(f.id)}">Раскрыть имя автора</button>` : ''}
        <button type="button" class="btn btn-outline btn-sm" data-action="edit-failure" data-id="${escapeHtml(f.id)}">Редактировать</button>
      </div>` : ''}
      ${supportBlockHtml(f)}
      ${commentsBlockHtml(f)}
    </article>
    ${fullPage ? relatedNavigationHtml(f) : ''}`;
  }

  function relatedNavigationHtml(f) {
    const all = publicApprovedFailures().filter((x) => x.id !== f.id);
    if (!all.length) return '';
    const next = sortFailures(all)[0];
    const related = all
      .map((x) => ({ f: x, score: (x.category === f.category ? 3 : 0) + x.tags.filter((t) => f.tags.includes(t)).length * 2 }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.f.likes - a.f.likes)
      .slice(0, 3)
      .map((x) => x.f);

    return `<nav class="story-navigation" aria-label="Продолжить экскурсию по музею">
      <button type="button" class="next-exhibit-card" data-action="open-full" data-id="${escapeHtml(next.id)}">
        <span><span class="next-kicker">Следующий экспонат</span><span class="next-title" style="display:block">${escapeHtml(next.title)}</span></span>
        <span class="next-arrow" aria-hidden="true">→</span>
      </button>
      ${related.length ? `<section aria-labelledby="related-heading">
        <h2 class="related-title" id="related-heading">Похожие провалы</h2>
        <div class="failures-grid">${related.map((x) => failureCardHtml(x)).join('')}</div>
      </section>` : ''}
    </nav>`;
  }

  function openDetailModal(f, trigger) {
    const changedStory = String(activeDetailId) !== String(f.id) || $('modal-overlay').hidden;
    activeDetailId = f.id;
    detailMode = 'modal';
    if (changedStory) { replyTarget = null; selectedTipAmount = 25; detailComments = []; }
    trackView(f.id);
    $('detail-modal-box').classList.remove('is-info');
    $('modal-title').textContent = f.title;
    $('detail-head-caption').textContent = f.title;
    $('modal-open-full').hidden = false;
    $('modal-open-full').dataset.id = f.id;
    $('modal-content').innerHTML = detailHtml(f, { fullPage: false });
    openDialog('modal-overlay', trigger);
    if (changedStory) {
      $('detail-modal-box').scrollTop = 0;
      loadCommentsFor(f.id);
    }
    syncCommentComposer($('modal-content'));
    syncSplitMode();
    const login = getAuthorInfo(f).login;
    if (login) ensureAuthorProfile(login).then(() => refreshOpenDetail());
    if (currentUser && login && !friendRemoteCache.length) refreshFriendCache().then(() => refreshOpenDetail());
  }

  function refreshOpenDetail() {
    if (!activeDetailId) return;
    const f = findFailure(activeDetailId);
    const container = detailContainer();
    if (!f || !container) return;
    const formState = captureDetailFormState();
    const modalBox = $('detail-modal-box');
    const modalScroll = detailMode === 'modal' ? modalBox.scrollTop : null;
    const winScroll = window.scrollY;
    container.innerHTML = detailHtml(f, { fullPage: detailMode === 'page' });
    restoreDetailFormState(formState);
    if (modalScroll !== null) modalBox.scrollTop = modalScroll;
    if (detailMode === 'page' && window.scrollY !== winScroll) window.scrollTo({ top: winScroll, behavior: 'auto' });
    syncCommentComposer(container);
  }

  function updatePageMeta(f) {
    if (!f) {
      document.title = DEFAULT_META.title;
      $('meta-og-title')?.setAttribute('content', DEFAULT_META.title);
      $('meta-og-description')?.setAttribute('content', DEFAULT_META.description);
      $('meta-og-type')?.setAttribute('content', 'website');
      const homeUrl = appUrl('');
      $('meta-og-url')?.setAttribute('content', homeUrl);
      $('meta-canonical')?.setAttribute('href', homeUrl);
      return;
    }
    const title = `${f.title} — КРАШТЕСТ`;
    const desc = truncate(f.lesson ? `Главный урок: ${f.lesson}` : f.context, 200);
    const url = shareLink(f.id);
    document.title = title;
    $('meta-og-title')?.setAttribute('content', title);
    $('meta-og-description')?.setAttribute('content', desc);
    $('meta-og-type')?.setAttribute('content', 'article');
    $('meta-og-url')?.setAttribute('content', url);
    $('meta-canonical')?.setAttribute('href', url);
  }

  function appUrl(subPath = '') {
    if (window.location.protocol === 'file:') return window.location.href.split('#')[0];
    return `${window.location.origin}${APP_BASE}/${String(subPath).replace(/^\//, '')}`;
  }

  function shareLink(failureId) {
    if (window.location.protocol === 'file:') return `${window.location.href.split('#')[0]}#fail=${encodeURIComponent(failureId)}`;
    return appUrl(`fail/${encodeURIComponent(failureId)}`);
  }

  function profileLink(login) {
    if (window.location.protocol === 'file:') return `${window.location.href.split('#')[0]}#u=${encodeURIComponent(login)}`;
    return appUrl(`u/${encodeURIComponent(login)}`);
  }

  function pushUrl(subPath, { replace = false } = {}) {
    if (window.location.protocol === 'file:') {
      const hash = subPath ? `#${subPath}` : '';
      if (replace) window.location.replace(hash); else window.location.hash = hash;
      return;
    }
    const url = appUrl(subPath);
    if (replace) window.history.replaceState({ krashtest: true }, '', url);
    else window.history.pushState({ krashtest: true }, '', url);
  }

  async function openFailurePage(id, { push = true, trigger = null } = {}) {
    for (const d of [...dialogStack].reverse()) closeDialog(d.id, { restoreFocus: false });
    showSection('fail');
    activeDetailId = String(id);
    detailMode = 'page';
    replyTarget = null;
    selectedTipAmount = 25;
    detailComments = [];
    if (push) pushUrl(`fail/${encodeURIComponent(id)}`);
    window.scrollTo({ top: 0, behavior: 'auto' });

    let f = findFailure(id);
    if (!f && isRemoteId(id) && remoteOnline) {
      $('fail-page-body').innerHTML = '<div class="empty-state empty-card"><p class="empty-title">Загружаем экспонат…</p></div>';
      try {
        const rows = await api(`failures?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
        if (Array.isArray(rows) && rows[0]) {
          remoteFailures.push(rows[0]);
          f = normalizeFailure(rows[0]);
        }
      } catch { /* покажем «не найдено» ниже */ }
    }

    if (activeDetailId !== String(id) || currentSection !== 'fail') return;
    if (!f) {
      updatePageMeta(null);
      document.title = 'Экспонат не найден — КРАШТЕСТ';
      $('fail-page-body').innerHTML = `<div class="empty-state empty-card">
        <p class="empty-icon" aria-hidden="true">🕳️</p>
        <h1 class="empty-title">Этот экспонат ещё не в музее</h1>
        <p class="empty-desc">Возможно, история ещё проходит модерацию, была удалена или ссылка устарела.</p>
        <button type="button" class="btn btn-primary" data-section-link="failures">Вернуться в музей</button>
      </div>`;
      return;
    }

    trackView(f.id);
    updatePageMeta(f);
    $('fail-page-body').innerHTML = detailHtml(f, { fullPage: true });
    syncCommentComposer($('fail-page-body'));
    loadCommentsFor(f.id);
    const login = getAuthorInfo(f).login;
    if (login) ensureAuthorProfile(login).then(() => refreshOpenDetail());
    if (currentUser && login) refreshFriendCache().then(() => refreshOpenDetail());
  }

  // === КОММЕНТАРИИ: ЗАГРУЗКА, ОТПРАВКА, ОТВЕТЫ, ЛАЙКИ ===
  async function loadCommentsFor(failureId) {
    const id = String(failureId);
    let remote = [];
    if (remoteOnline && isRemoteId(id)) {
      try {
        const rows = await api(`comments?failure_id=eq.${encodeURIComponent(id)}&order=created_at.asc&limit=200`);
        if (Array.isArray(rows)) remote = rows;
      } catch { /* локальный кэш ниже */ }
    }
    const local = (storage.get(KEYS.localComments, []) || []).filter((c) => String(c.failure_id) === id);
    const demo = id.startsWith('local_demo_') && !remoteOnline ? getDemoComments().filter((c) => String(c.failure_id) === id) : [];
    const seen = new Set();
    const merged = [...remote, ...demo, ...local].filter((c) => {
      const k = String(c.id);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).map(normalizeComment).sort((a, b) => (toValidDate(a.createdAt)?.getTime() || 0) - (toValidDate(b.createdAt)?.getTime() || 0));

    updateFailureMeta(id, { comments_count: Math.max(findFailure(id)?.commentsCount || 0, merged.length) });
    if (String(activeDetailId) !== id) return;
    detailComments = merged;
    refreshOpenDetail();
    await ensureProfilesForLogins(merged.filter((c) => !c.anonymous).map((c) => c.userLogin));
    if (String(activeDetailId) === id) refreshOpenDetail();
  }

  function currentDisplayName() {
    if (!currentUser) return 'Гость';
    return loadCareerProfile().displayName || currentUser.display_name || currentUser.login || currentUser.username || 'Участник';
  }

  function updateCommentIdentityPreview(scope) {
    const anon = scope.querySelector('[data-comment-anon]');
    const label = scope.querySelector('[data-comment-identity]');
    if (anon && label) label.textContent = anon.checked ? 'Анонимно' : currentDisplayName();
  }

  async function submitComment(form) {
    if (!currentUser) { openAuth(form); return; }
    const failureId = form.dataset.id;
    const textarea = form.querySelector('[data-comment-input]');
    const anon = form.querySelector('[data-comment-anon]')?.checked || false;
    const text = textarea.value.trim();
    if (!text) { showToast('Напишите комментарий.', 'error'); textarea.focus(); return; }
    const submitBtn = form.querySelector('[type="submit"]');
    if (form.dataset.sending === '1') return;
    form.dataset.sending = '1';
    submitBtn.disabled = true;

    const author = anon ? 'Анонимно' : currentDisplayName();
    const extended = {
      failure_id: isRemoteId(failureId) && /^\d+$/.test(failureId) ? Number(failureId) : failureId,
      author,
      text,
      user_login: anon ? null : currentUser.login,
      anonymous: anon,
      parent_id: replyTarget?.id || null,
      likes: 0,
    };
    if (isRemoteUser()) extended.user_id = currentUser.id;

    try {
      if (remoteOnline && isRemoteId(failureId)) {
        const rows = await apiWithColumnFallback('comments', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(extended),
        }, ['user_login', 'anonymous', 'parent_id', 'likes', 'user_id']);
        const saved = Array.isArray(rows) && rows[0] ? rows[0] : { ...extended, id: `local_c_${Date.now()}`, created_at: new Date().toISOString() };
        commentMeta[String(saved.id)] = {
          user_login: extended.user_login,
          anonymous: anon,
          parent_id: extended.parent_id,
          user_id: currentUser.id,
        };
        storage.set(KEYS.commentMeta, commentMeta);
      } else {
        const all = storage.get(KEYS.localComments, []);
        all.push({ ...extended, id: `local_c_${Date.now()}`, failure_id: failureId, created_at: new Date().toISOString() });
        storage.set(KEYS.localComments, all);
      }
      replyTarget = null;
      await loadCommentsFor(failureId);
      showToast('Комментарий опубликован');
      const container = detailContainer();
      container?.querySelector('[data-comment-input]')?.focus({ preventScroll: true });
    } catch (err) {
      showToast(`Не удалось отправить комментарий: ${err.message}`, 'error');
    } finally {
      delete form.dataset.sending;
      if (textarea?.isConnected) updateComposerState(textarea);
      else submitBtn.disabled = false;
    }
  }

  async function toggleCommentLike(commentId) {
    const key = String(commentId);
    const likedList = (storage.get(KEYS.commentLikes, []) || []).map(String);
    const idx = likedList.indexOf(key);
    const comment = detailComments.find((c) => c.id === key);
    if (!comment) return;
    const liked = idx < 0;
    if (liked) likedList.push(key); else likedList.splice(idx, 1);
    comment.likes = Math.max(0, comment.likes + (liked ? 1 : -1));
    storage.set(KEYS.commentLikes, likedList);
    commentMeta[key] = { ...(commentMeta[key] || {}), likes: comment.likes };
    storage.set(KEYS.commentMeta, commentMeta);
    if (remoteOnline && isRemoteId(key)) {
      api(`comments?id=eq.${encodeURIComponent(key)}`, { method: 'PATCH', body: JSON.stringify({ likes: comment.likes }) }).catch(() => {});
    }
    if (liked) haptic(6);
    const container = detailContainer();
    if (container) {
      container.querySelectorAll('[data-action="like-comment"]').forEach((btn) => {
        if (btn.dataset.commentId !== key) return;
        btn.classList.toggle('is-active', liked);
        btn.setAttribute('aria-pressed', String(liked));
        btn.innerHTML = `${liked ? '❤️' : '🤍'} <span>${formatNumber(comment.likes)}</span>`;
      });
    } else {
      refreshOpenDetail();
    }
  }

  // === ПОДДЕРЖКА ГРАБЛЯМИ (ОТДЕЛЬНО ОТ КОММЕНТАРИЕВ) ===
  async function updateBalance(delta) {
    if (!currentUser) return;
    currentUser.balance = Math.max(0, (Number(currentUser.balance) || 0) + delta);
    storage.set(KEYS.user, currentUser);
    if (!isRemoteUser()) {
      const users = storage.get(KEYS.localUsers, {});
      if (users[currentUser.login]) { users[currentUser.login].balance = currentUser.balance; storage.set(KEYS.localUsers, users); }
    }
    updateAuthUI();
    if (isRemoteUser() && remoteOnline) {
      try {
        await api(`users?id=eq.${encodeURIComponent(currentUser.id)}`, { method: 'PATCH', body: JSON.stringify({ balance: currentUser.balance }) });
      } catch { /* баланс сохранён локально */ }
    }
  }

  async function requestDonation(failureId, scope) {
    if (!currentUser) { openAuth(scope); return; }
    const f = findFailure(failureId);
    if (!f || isOwner(f) || donationBusy) return;
    const container = scope.closest('[data-detail-id]') || detailContainer();
    const input = container?.querySelector('[data-tip-custom]');
    const raw = String(input?.value ?? selectedTipAmount).trim();
    const amount = Number(raw);
    const balance = Number(currentUser.balance) || 0;

    if (!/^\d+$/.test(raw) || !Number.isInteger(amount) || amount < 1) {
      showToast('Укажите целое число Граблей от 1.', 'error');
      input?.focus();
      return;
    }
    if (amount > balance) {
      showToast(`Недостаточно Граблей: доступно ${formatNumber(balance)} 🌾.`, 'error');
      input?.focus();
      return;
    }

    const author = getAuthorInfo(f);
    const confirmed = await askConfirm({
      title: 'Подарить Грабли автору?',
      text: 'Это отдельный перевод в поддержку честного разбора. Комментарий при этом не отправляется, отменить перевод нельзя.',
      summaryHtml: `<div><span>Получатель</span><strong>${escapeHtml(author.hidden ? 'Автор истории' : author.name)}</strong></div>
        <div><span>Списание</span><strong style="color:var(--accent)">−${formatNumber(amount)} 🌾</strong></div>
        <div><span>Останется на балансе</span><strong>${formatNumber(balance - amount)} 🌾</strong></div>`,
      confirmText: `Подарить ${formatNumber(amount)} 🌾`,
    });
    if (!confirmed) return;

    donationBusy = true;
    refreshOpenDetail();
    try {
      await updateBalance(-amount);
      if (remoteOnline && f.userId && isRemoteId(f.userId)) {
        try {
          const rows = await api(`users?id=eq.${encodeURIComponent(f.userId)}&select=id,balance&limit=1`);
          const recipient = Array.isArray(rows) ? rows[0] : null;
          if (recipient) {
            await api(`users?id=eq.${encodeURIComponent(f.userId)}`, { method: 'PATCH', body: JSON.stringify({ balance: (Number(recipient.balance) || 0) + amount }) });
          }
        } catch { /* запись о переводе ниже */ }
      } else if (!remoteOnline && f.userLogin) {
        const users = storage.get(KEYS.localUsers, {});
        if (users[f.userLogin]) { users[f.userLogin].balance = (Number(users[f.userLogin].balance) || 0) + amount; storage.set(KEYS.localUsers, users); }
      }

      const donation = {
        id: `local_d_${Date.now()}`,
        failure_id: f.id,
        from_login: currentUser.login,
        to_login: f.userLogin || null,
        amount,
        created_at: new Date().toISOString(),
      };
      const all = storage.get(KEYS.donations, []);
      all.push(donation);
      storage.set(KEYS.donations, all);
      updateFailureMeta(f.id, { donations_total: (f.donationsTotal || 0) + amount });

      if (remoteOnline && isRemoteId(f.id)) {
        apiWithColumnFallback('donations', {
          method: 'POST',
          body: JSON.stringify({
            failure_id: /^\d+$/.test(f.id) ? Number(f.id) : f.id,
            sender_id: isRemoteUser() ? currentUser.id : null,
            recipient_id: isRemoteId(f.userId) ? f.userId : null,
            amount,
          }),
        }, ['sender_id', 'recipient_id']).catch(() => {});
      }
      showToast(`Спасибо за поддержку! Автору передано ${formatNumber(amount)} 🌾`);
    } finally {
      donationBusy = false;
      refreshOpenDetail();
      renderCards();
    }
  }

  // === ПОДЕЛИТЬСЯ И PNG ===
  function openShare(failureId, trigger) {
    const f = findFailure(failureId);
    if (!f) return;
    shareFailureId = f.id;
    $('share-story-title').textContent = f.title;
    $('share-url-input').value = shareLink(f.id);
    $('share-copy-btn').textContent = 'Копировать';
    $('share-native-btn').hidden = !(navigator.share);
    openDialog('share-overlay', trigger);
  }

  function downloadCard(f) {
    const W = 1080, H = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const x = canvas.getContext('2d');
    if (!x) { showToast('Скачивание карточки не поддерживается в этом браузере.', 'error'); return; }
    const g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#1a1a24'); g.addColorStop(1, '#0a0a0f');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = '#ff4757'; x.fillRect(0, 0, W, 14);
    x.textAlign = 'left';
    x.fillStyle = '#ff4757'; x.font = '600 30px monospace';
    const cat = CATEGORIES[normalizeCategory(f.category)];
    x.fillText(`КРАШТЕСТ · ${cat.label.toUpperCase()}`, 80, 110);
    x.fillStyle = '#f2f2f7'; x.font = 'bold 56px sans-serif';
    const titleBottom = wrapCanvasText(x, f.title, 80, 220, W - 160, 68, 4);
    let y = titleBottom + 50;
    x.fillStyle = '#a5a5b8'; x.font = '31px sans-serif';
    y = wrapCanvasText(x, truncate(f.context, 260), 80, y + 20, W - 160, 44, 4);
    const boxTop = Math.max(y + 40, 840);
    x.fillStyle = 'rgba(46,213,115,0.1)';
    x.fillRect(70, boxTop, W - 140, 1350 - boxTop - 140);
    x.fillStyle = '#2ed573'; x.fillRect(70, boxTop, 8, 1350 - boxTop - 140);
    x.font = '600 26px monospace';
    x.fillText('04 · ГЛАВНЫЙ УРОК', 100, boxTop + 52);
    x.fillStyle = '#f2f2f7'; x.font = '500 33px sans-serif';
    wrapCanvasText(x, truncate(f.lesson, 220), 100, boxTop + 108, W - 200, 45, 5);
    x.fillStyle = '#7c7c90'; x.font = '26px monospace';
    x.fillText('КРАШТЕСТ · честная база опыта', 80, H - 60);
    try {
      const a = document.createElement('a');
      a.download = `krashtest-${f.id}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
      showToast('Карточка PNG скачана');
    } catch { showToast('Не удалось скачать PNG в этом окружении.', 'error'); }
  }

  function wrapCanvasText(x, text, left, top, maxW, lineH, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    let line = '';
    const lines = [];
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (x.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    }
    if (line) lines.push(line);
    lines.slice(0, maxLines).forEach((l, i) => x.fillText(l, left, top + i * lineH));
    return top + Math.min(lines.length, maxLines) * lineH;
  }

  async function shareAction(action) {
    if (!shareFailureId) return;
    const f = findFailure(shareFailureId);
    const url = shareLink(shareFailureId);
    const title = f ? f.title : 'Провал из музея КРАШТЕСТ';
    if (action === 'telegram') {
      window.open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`, '_blank', 'noopener');
    } else if (action === 'vk') {
      window.open(`https://vk.com/share.php?url=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}`, '_blank', 'noopener');
    } else if (action === 'native' && navigator.share) {
      try { await navigator.share({ title, text: title, url }); } catch { /* пользователь закрыл шеринг */ }
    } else if (action === 'download' && f) {
      downloadCard(f);
    }
  }

  // === ЖАЛОБЫ И ПРЕДЛОЖЕНИЯ РАБОТЫ ===
  function openReport(failureId, trigger) {
    reportFailureId = String(failureId);
    $('report-form').reset();
    openDialog('report-overlay', trigger);
  }

  async function submitReport(e) {
    e.preventDefault();
    if (!reportFailureId) return;
    const record = {
      failure_id: reportFailureId,
      reason: $('report-reason').value,
      details: $('report-details').value.trim(),
      reporter_login: currentUser?.login || null,
      created_at: new Date().toISOString(),
    };
    const queue = storage.get(KEYS.reports, []);
    queue.push({ ...record, id: `local_r_${Date.now()}` });
    storage.set(KEYS.reports, queue);
    if (remoteOnline && isRemoteId(reportFailureId)) {
      try {
        await apiWithColumnFallback('reports', {
          method: 'POST',
          body: JSON.stringify({
            failure_id: /^\d+$/.test(reportFailureId) ? Number(reportFailureId) : reportFailureId,
            reason: record.reason,
            details: record.details,
          }),
        }, ['details']);
      } catch { /* жалоба остаётся в локальной очереди */ }
    }
    closeDialog('report-overlay');
    showToast('Жалоба принята. Спасибо, что помогаете беречь музей.');
  }

  async function openJobOffer(login, failureId, trigger) {
    if (login) await ensureAuthorProfile(login);
    const f = failureId ? findFailure(failureId) : null;
    const profile = login ? publicProfiles[login] || {} : {};
    const localCareer = currentUser?.login === login ? loadCareerProfile() : {};
    const name = localCareer.displayName || profile.display_name || profile.displayName || login || 'Автор';
    const tg = telegramHandle(localCareer.telegram || profile.telegram);
    const links = [
      tg ? { label: '✈ Написать в Telegram', href: `https://t.me/${tg}` } : null,
      normalizeUrl(localCareer.resume || profile.resume) ? { label: '📄 Открыть резюме', href: normalizeUrl(localCareer.resume || profile.resume) } : null,
      normalizeUrl(localCareer.linkedin || profile.linkedin) ? { label: 'LinkedIn', href: normalizeUrl(localCareer.linkedin || profile.linkedin) } : null,
      normalizeUrl(localCareer.github || profile.github) ? { label: 'GitHub', href: normalizeUrl(localCareer.github || profile.github) } : null,
    ].filter(Boolean);

    $('job-content').innerHTML = `<p class="modal-subtitle">${escapeHtml(name)} открыт(а) к предложениям. Пишите по делу: роль, формат, вилка и ссылка на вакансию экономят время обеим сторонам.</p>
      ${links.length ? `<div class="career-links" style="margin-bottom:16px">${links.map((l) => `<a class="career-link" href="${escapeHtml(l.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)} ↗</a>`).join('')}</div>` : ''}
      <form class="stack-form" id="job-offer-form" data-login="${escapeHtml(login || '')}" data-failure-id="${escapeHtml(failureId || '')}">
        <div><label class="form-label" for="job-company">Компания и роль</label><input id="job-company" class="form-input" required></div>
        <div><label class="form-label" for="job-contact">Ваш контакт для ответа</label><input id="job-contact" class="form-input" aria-describedby="job-contact-hint" required><p class="field-hint" id="job-contact-hint">Telegram или email</p></div>
        <div><label class="form-label" for="job-message">О предложении</label><textarea id="job-message" class="form-textarea" rows="3" aria-describedby="job-message-hint" required></textarea><p class="field-hint" id="job-message-hint">Команда, задачи и чем зацепил разбор${f ? ` «${escapeHtml(truncate(f.title, 50))}»` : ''}</p></div>
        <button type="submit" class="btn btn-primary btn-full">${links.length ? 'Скопировать текст обращения' : 'Оставить заявку автору'}</button>
        <p class="field-hint">${links.length ? 'Текст скопируется в буфер — вставьте его в открытый чат автору.' : 'Заявка сохранится и будет передана автору при подключении внутренних уведомлений. Личные данные автора не раскрываются.'}</p>
      </form>`;
    openDialog('job-overlay', trigger);
  }

  async function submitJobOffer(form) {
    const company = $('job-company').value.trim();
    const contact = $('job-contact').value.trim();
    const message = $('job-message').value.trim();
    if (!company || !contact || !message) { showToast('Заполните все поля обращения.', 'error'); return; }
    const text = `Здравствуйте! Нашёл(ла) вас в КРАШТЕСТЕ.\nКомпания / роль: ${company}\n${message}\nКонтакт для ответа: ${contact}`;
    const record = { to_login: form.dataset.login, failure_id: form.dataset.failureId || null, company, contact, message, created_at: new Date().toISOString() };
    const list = storage.get(KEYS.jobOffers, []);
    list.push(record);
    storage.set(KEYS.jobOffers, list);
    if ($('job-content').querySelector('.career-links')) {
      const ok = await copyText(text);
      showToast(ok ? 'Текст обращения скопирован — вставьте его в чат автору' : 'Не удалось скопировать текст', ok ? 'success' : 'error');
      if (ok) closeDialog('job-overlay');
    } else {
      if (remoteOnline) api('job_offers', { method: 'POST', body: JSON.stringify(record) }).catch(() => {});
      closeDialog('job-overlay');
      showToast('Заявка сохранена для передачи автору');
    }
  }

  // === ФОРМА ДОБАВЛЕНИЯ: 2 ШАГА, ВАЛИДАЦИЯ, ЧЕРНОВИК ===
  // Минимальной длины нет — достаточно непустого поля любой длины
  const FIELD_MIN = { title: 1, context: 1, decision: 1, outcome: 1, lesson: 1 };
  const touchedFields = new Set();

  function fieldInput(name) {
    return $(`failure-${name}`);
  }

  function isFieldValid(name) {
    const el = fieldInput(name);
    if (!el) return true;
    const value = el.value.trim();
    if (name === 'category') return Boolean(CATEGORIES[value]);
    return value.length >= (FIELD_MIN[name] || 1);
  }

  function validateField(name, { showError = false } = {}) {
    const el = fieldInput(name);
    const group = el?.closest('[data-field-group]');
    if (!el || !group) return true;
    const valid = isFieldValid(name);
    group.classList.toggle('is-valid', valid);
    const shouldShowError = showError && !valid;
    group.classList.toggle('is-invalid', shouldShowError);
    el.setAttribute('aria-invalid', String(shouldShowError));
    const err = $(`error-failure-${name}`);
    if (err) err.hidden = !shouldShowError;
    return valid;
  }

  function validateStep(step, { showErrors = true } = {}) {
    const names = step === 1 ? ['title', 'category', 'context'] : ['decision', 'outcome', 'lesson'];
    let firstInvalid = null;
    for (const name of names) {
      if (showErrors) touchedFields.add(name);
      if (!validateField(name, { showError: showErrors }) && !firstInvalid) firstInvalid = fieldInput(name);
    }
    if (firstInvalid && showErrors) firstInvalid.focus({ preventScroll: false });
    return !firstInvalid;
  }

  function updateCounters() {
    document.querySelectorAll('[data-counter-for]').forEach((counter) => {
      const input = $(counter.dataset.counterFor);
      if (!input) return;
      counter.textContent = formatNumber(input.value.length);
      counter.title = 'Набрано символов — без ограничений длины';
      counter.classList.remove('is-near-limit');
    });
  }

  function setFormStep(step, { focus = false } = {}) {
    currentFormStep = step === 2 ? 2 : 1;
    $('form-step-1').hidden = currentFormStep !== 1;
    $('form-step-2').hidden = currentFormStep !== 2;
    $('form-back-btn').hidden = currentFormStep !== 2;
    $('form-next-btn').hidden = currentFormStep !== 1;
    $('submit-btn').hidden = currentFormStep !== 2;
    $('form-progress-fill').style.width = currentFormStep === 2 ? '100%' : '0%';

    document.querySelectorAll('[data-goto-step]').forEach((btn) => {
      const n = Number(btn.dataset.gotoStep);
      btn.classList.toggle('is-active', n === currentFormStep);
      btn.classList.toggle('is-done', n < currentFormStep);
      if (n === currentFormStep) btn.setAttribute('aria-current', 'step'); else btn.removeAttribute('aria-current');
    });

    if (currentFormStep === 2) renderFormPreview();
    const box = $('submit-overlay').querySelector('.modal-form');
    if (box) box.scrollTop = 0;
    if (focus) {
      const first = currentFormStep === 1 ? $('failure-title') : $('failure-decision');
      first?.focus({ preventScroll: true });
    }
  }

  function collectFormData() {
    return {
      title: $('failure-title').value.trim(),
      category: $('failure-category').value,
      tags: parseTags($('failure-tags').value),
      context: $('failure-context').value.trim(),
      decision: $('failure-decision').value.trim(),
      outcome: $('failure-outcome').value.trim(),
      lesson: $('failure-lesson').value.trim(),
      anonymous: $('failure-anonymous').checked,
      step: currentFormStep,
    };
  }

  function isFormEmpty() {
    const d = collectFormData();
    return !d.title && !d.category && !d.context && !d.decision && !d.outcome && !d.lesson && photos.length === 0;
  }

  function renderFormTagChips() {
    $('form-tag-chips').innerHTML = tagChipsHtml(parseTags($('failure-tags').value), { interactive: false });
  }

  function renderFormPreview() {
    const d = collectFormData();
    const pseudo = normalizeFailure({
      id: 'preview',
      ...d,
      author_name: d.anonymous ? 'Анонимно' : currentDisplayName(),
      user_login: d.anonymous ? null : currentUser?.login,
      created_at: new Date().toISOString(),
      status: 'approved',
      photos,
      likes: 0,
      views: 0,
    });
    $('form-card-preview').innerHTML = failureCardHtml(pseudo, { preview: true });
  }

  function saveDraft({ silent = false } = {}) {
    if (editingId) return false;
    const data = collectFormData();
    if (isFormEmpty()) {
      if (!silent) showToast('Черновик пока пуст — добавьте хотя бы название.', 'error');
      return false;
    }
    const photoChars = photos.reduce((sum, src) => sum + src.length, 0);
    const includePhotos = photoChars <= MAX_DRAFT_PHOTO_CHARS;
    const record = {
      ...data,
      photos: includePhotos ? photos : [],
      savedAt: new Date().toISOString(),
    };
    const persisted = storage.set(draftKey(), record);
    $('draft-clear').hidden = false;
    $('draft-status').textContent = `Черновик сохранён · ${formatTimeShort(record.savedAt)}${persisted ? '' : ' (в памяти вкладки)'}${includePhotos ? '' : ' · фото прикрепите заново'}`;
    if (!silent) showToast('Черновик сохранён в этом браузере');
    return true;
  }

  function scheduleDraftSave() {
    if (editingId) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { if (formTouched && !isFormEmpty()) saveDraft({ silent: true }); }, 700);
  }

  function loadDraft() {
    return storage.get(draftKey(), null);
  }

  function applyDraft(draft) {
    if (!draft) return;
    $('failure-title').value = draft.title || '';
    const draftCategory = String(draft.category || '');
    const hasDraftCategory = Object.prototype.hasOwnProperty.call(CATEGORIES, draftCategory) || Object.prototype.hasOwnProperty.call(LEGACY_CATEGORY_MAP, draftCategory);
    $('failure-category').value = hasDraftCategory ? normalizeCategory(draftCategory) : '';
    $('failure-tags').value = (draft.tags || []).join(', ');
    $('failure-context').value = draft.context || '';
    $('failure-decision').value = draft.decision || '';
    $('failure-outcome').value = draft.outcome || '';
    $('failure-lesson').value = draft.lesson || '';
    $('failure-anonymous').checked = Boolean(draft.anonymous);
    photos = (draft.photos || []).filter(isSafeImageSrc).slice(0, MAX_PHOTOS);
    formTouched = true;
    refreshFormUI();
    $('draft-status').textContent = `Черновик восстановлен · ${formatDateTime(draft.savedAt) || formatTimeShort(draft.savedAt)}`;
    $('draft-clear').hidden = false;
    setFormStep(draft.step === 2 ? 2 : 1);
  }

  function clearDraft({ resetForm = false } = {}) {
    storage.remove(draftKey());
    $('draft-status').textContent = '';
    $('draft-clear').hidden = true;
    if (resetForm) resetSubmitForm();
  }

  function clearValidationErrors() {
    delete $('submit-form').dataset.attempted;
    touchedFields.clear();
    document.querySelectorAll('#submit-form [data-field-group]').forEach((g) => g.classList.remove('is-invalid'));
    document.querySelectorAll('#submit-form [aria-invalid]').forEach((el) => el.setAttribute('aria-invalid', 'false'));
    document.querySelectorAll('#submit-form .field-error').forEach((el) => { el.hidden = true; });
  }

  function resetSubmitForm() {
    $('submit-form').reset();
    clearValidationErrors();
    $('editing-failure-id').value = '';
    editingId = null;
    photos = [];
    formTouched = false;
    document.querySelectorAll('#submit-form [data-field-group]').forEach((g) => g.classList.remove('is-valid'));
    renderPhotoPreviews();
    refreshFormUI();
  }

  function refreshFormUI() {
    updateCounters();
    renderFormTagChips();
    Object.keys(FIELD_MIN).forEach((name) => validateField(name, { showError: touchedFields.has(name) }));
    validateField('category', { showError: touchedFields.has('category') });
    if (currentFormStep === 2) renderFormPreview();
  }

  function stripPlaceholders(root = document) {
    root.querySelectorAll('input[placeholder], textarea[placeholder]').forEach((el) => el.removeAttribute('placeholder'));
  }

  function openSubmitDialog({ editFailure = null, resumeDraft = false, trigger = null } = {}) {
    stripPlaceholders();
    closeSidebar();
    if (editFailure) {
      resetSubmitForm();
      clearTimeout(draftTimer);
      editingId = editFailure.id;
      $('editing-failure-id').value = editFailure.id;
      $('submit-title').textContent = 'Редактировать провал';
      $('submit-btn').querySelector('.btn-text').textContent = 'Сохранить изменения';
      $('save-draft-btn').hidden = true;
      $('draft-status').textContent = 'Редактирование существующей истории — черновик новой истории не изменится.';
      $('draft-clear').hidden = true;
      $('failure-title').value = editFailure.title;
      $('failure-category').value = editFailure.category;
      $('failure-tags').value = editFailure.tags.join(', ');
      $('failure-context').value = editFailure.context;
      $('failure-decision').value = editFailure.decision;
      $('failure-outcome').value = editFailure.outcome;
      $('failure-lesson').value = editFailure.lesson;
      $('failure-anonymous').checked = editFailure.anonymous;
      photos = [...editFailure.photos];
      renderPhotoPreviews();
      refreshFormUI();
      setFormStep(1);
    } else {
      if (editingId) resetSubmitForm();
      else clearValidationErrors();
      $('submit-title').textContent = 'Добавь свой провал';
      $('submit-btn').querySelector('.btn-text').textContent = 'Отправить на проверку';
      $('save-draft-btn').hidden = false;
      const draft = loadDraft();
      if (draft && (resumeDraft || isFormEmpty())) applyDraft(draft);
      else if (!draft) {
        $('draft-status').textContent = 'Черновик сохраняется автоматически в этом браузере';
        $('draft-clear').hidden = true;
      } else {
        $('draft-clear').hidden = false;
      }
      if (!formTouched && !draft) setFormStep(1);
      refreshFormUI();
    }
    for (const id of ['modal-overlay']) {
      if (!$(id).hidden) closeDialog(id, { restoreFocus: false });
    }
    openDialog('submit-overlay', trigger);
  }

  function closeSubmitDialog() {
    if (!editingId && formTouched && !isFormEmpty()) saveDraft({ silent: true });
    closeDialog('submit-overlay');
  }

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxW = 960;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) { resolve(reader.result); return; }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.74));
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function handlePhotoSelection(e) {
    const files = Array.from(e.target.files || []);
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) { showToast('Максимум 5 файлов на одну историю.', 'error'); e.target.value = ''; return; }
    if (files.length > room) showToast(`Добавлены первые ${room} файлов — лимит 5 шт.`, 'error');
    for (const file of files.slice(0, room)) {
      const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
      try {
        if (isGif) {
          if (file.size > MAX_GIF_BYTES) { showToast(`GIF «${file.name}» больше 2 МБ.`, 'error'); continue; }
          photos.push(await readFileAsDataURL(file));
        } else {
          photos.push(await compressImage(file));
        }
      } catch { showToast(`Не удалось прочитать «${file.name}».`, 'error'); }
    }
    e.target.value = '';
    formTouched = true;
    renderPhotoPreviews();
    renderFormPreview();
    scheduleDraftSave();
  }

  function renderPhotoPreviews() {
    $('photo-previews').innerHTML = photos.map((src, i) => `<div class="photo-preview">
      <img src="${escapeHtml(src)}" alt="Прикреплённое фото ${i + 1}">
      <button type="button" class="photo-preview-remove" data-action="remove-photo" data-index="${i}" aria-label="Удалить фото ${i + 1}">&times;</button>
    </div>`).join('');
  }

  async function uploadPhotos() {
    if (!remoteOnline || !photos.length) return photos.filter((p) => p.startsWith('https://'));
    const urls = [];
    for (const src of photos) {
      if (src.startsWith('https://')) { urls.push(src); continue; }
      try {
        const blob = await (await fetch(src)).blob();
        const ext = blob.type === 'image/gif' ? 'gif' : blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
        const path = `${currentUser.id}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
        const up = await fetch(`${SUPABASE_URL}/storage/v1/object/failure-photos/${path}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}`, apikey: SUPABASE_ANON_KEY, 'Content-Type': blob.type || 'image/jpeg' },
          body: blob,
        });
        if (up.ok) urls.push(`${SUPABASE_URL}/storage/v1/object/public/failure-photos/${path}`);
      } catch { /* пропускаем незагрузившееся фото, текст не теряем */ }
    }
    return urls;
  }

  async function submitFailure(e) {
    e.preventDefault();
    $('submit-form').dataset.attempted = '1';
    const step1Ok = validateStep(1, { showErrors: true });
    if (!step1Ok) { setFormStep(1); validateStep(1, { showErrors: true }); return; }
    if (!validateStep(2, { showErrors: true })) { setFormStep(2); validateStep(2, { showErrors: true }); return; }

    if (!currentUser) {
      saveDraft({ silent: true });
      resumeAfterAuth = true;
      $('auth-subtitle').textContent = 'Черновик уже сохранён. Войдите или зарегистрируйтесь — затем останется нажать «Отправить на проверку».';
      openAuth($('submit-btn'));
      return;
    }

    const btn = $('submit-btn');
    btn.classList.add('loading');
    btn.disabled = true;
    const d = collectFormData();

    try {
      const uploadedUrls = await uploadPhotos();
      const displayName = currentDisplayName();
      const existing = editingId ? findFailure(editingId) : null;
      const record = {
        title: d.title,
        category: d.category,
        context: d.context,
        story: d.context,
        decision: d.decision,
        outcome: d.outcome,
        lesson: d.lesson,
        tags: d.tags,
        anonymous: d.anonymous,
        is_anonymous: d.anonymous,
        author_name: d.anonymous ? 'Анонимно' : displayName,
        user_login: d.anonymous ? null : currentUser.login,
        photos: uploadedUrls,
      };
      if (!editingId) {
        record.status = 'pending';
        record.likes = 0;
        if (isRemoteUser()) record.user_id = currentUser.id;
      }

      let savedRemote = null;
      let remoteRejectedCategory = false;
      if (remoteOnline && (!editingId || isRemoteId(editingId))) {
        const path = editingId ? `failures?id=eq.${encodeURIComponent(editingId)}` : 'failures';
        const method = editingId ? 'PATCH' : 'POST';
        try {
          const rows = await apiWithColumnFallback(path, {
            method,
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify(record),
          }, ['tags', 'story', 'is_anonymous', 'user_id']);
          savedRemote = Array.isArray(rows) && rows[0] ? rows[0] : { ...record, id: editingId || `remote_${Date.now()}` };
          updateFailureMeta(String(savedRemote.id), { tags: d.tags });
          const idx = remoteFailures.findIndex((x) => String(x.id) === String(savedRemote.id));
          if (idx >= 0) remoteFailures[idx] = { ...remoteFailures[idx], ...savedRemote };
          else remoteFailures.unshift(savedRemote);
        } catch (err) {
          // На сервере ещё старый CHECK по category и миграция не применена — не теряем историю, сохраняем локально
          if (/23514|check constraint/i.test(err?.message || '') && /category/i.test(err?.message || '')) {
            remoteRejectedCategory = true;
          } else {
            throw err;
          }
        }
      }
      if (!savedRemote) {
        const localRecord = {
          ...record,
          id: editingId || `local_${Date.now()}`,
          owner_login: currentUser.login,
          user_id: currentUser.id,
          status: existing?.status || 'pending',
          created_at: existing?.createdAt || new Date().toISOString(),
          likes: existing?.likes || 0,
          views: existing?.views || 0,
        };
        const idx = localFailures.findIndex((x) => String(x.id) === String(localRecord.id));
        if (idx >= 0) localFailures[idx] = { ...localFailures[idx], ...localRecord };
        else localFailures.unshift(localRecord);
        storage.set(KEYS.localFailures, localFailures);
      }

      const wasEditing = Boolean(editingId);
      const editedId = editingId;
      if (!wasEditing) clearDraft();
      resetSubmitForm();
      setFormStep(1);
      closeDialog('submit-overlay');
      renderCards();

      if (wasEditing) {
        showToast(remoteOnline ? 'Изменения сохранены' : 'Изменения сохранены локально');
        if (currentSection === 'fail') await openFailurePage(editedId, { push: false });
      } else {
        showToast(remoteRejectedCategory
          ? 'Сохранено со статусом «На проверке» локально — на сервере ещё не обновлён список категорий.'
          : remoteOnline
            ? 'Отправлено на проверку. История появится в музее после модерации.'
            : 'Сохранено со статусом «На проверке» локально — сервер сейчас недоступен.');
        switchSection('failures', { view: 'mine' });
        renderCards();
      }
    } catch (err) {
      showToast(`Не удалось отправить историю: ${err.message}`, 'error');
    } finally {
      btn.classList.remove('loading');
      btn.disabled = false;
    }
  }

  async function deleteFailure(id) {
    const f = findFailure(id);
    if (!f || !isOwner(f)) return;
    const ok = await askConfirm({
      title: 'Удалить историю?',
      text: `«${truncate(f.title, 90)}» будет удалена из музея вместе с привязкой к вашему профилю. Это действие нельзя отменить.`,
      confirmText: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    if (remoteOnline && isRemoteId(id)) {
      try { await api(`failures?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }); }
      catch (err) { showToast(`Не удалось удалить: ${err.message}`, 'error'); return; }
    }
    remoteFailures = remoteFailures.filter((x) => String(x.id) !== String(id));
    localFailures = localFailures.filter((x) => String(x.id) !== String(id));
    storage.set(KEYS.localFailures, localFailures);
    for (const d of [...dialogStack].reverse()) closeDialog(d.id, { restoreFocus: false });
    showToast('История удалена');
    if (currentSection === 'fail') switchSection('failures');
    else { renderCards(); if (currentSection === 'profile') loadProfile(activeProfileLogin); }
  }

  async function revealAuthor(id) {
    const f = findFailure(id);
    if (!f || !currentUser || !isOwner(f)) return;
    const patch = { anonymous: false, is_anonymous: false, author_name: currentDisplayName(), user_login: currentUser.login };
    if (remoteOnline && isRemoteId(id)) {
      try {
        await apiWithColumnFallback(`failures?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }, ['is_anonymous']);
      } catch (err) { showToast(`Ошибка: ${err.message}`, 'error'); return; }
    }
    const remoteItem = remoteFailures.find((x) => String(x.id) === String(id));
    if (remoteItem) Object.assign(remoteItem, patch);
    const localItem = localFailures.find((x) => String(x.id) === String(id));
    if (localItem) { Object.assign(localItem, patch); storage.set(KEYS.localFailures, localFailures); }
    updateFailureMeta(id, patch);
    showToast('Имя автора теперь видно в музее');
    refreshOpenDetail();
    renderCards();
  }

  // === АВТОРИЗАЦИЯ ===
  function updateAuthUI() {
    const loggedIn = Boolean(currentUser);
    $('auth-btn').hidden = loggedIn;
    $('nav-profile-btn').hidden = !loggedIn;
    $('balance-badge').hidden = !loggedIn;
    $('sidebar-logout').hidden = !loggedIn;
    $('profile-logout').hidden = !loggedIn;
    if (loggedIn) {
      $('balance-value').textContent = formatNumber(currentUser.balance || 0);
      const name = currentDisplayName();
      $('nav-username').textContent = name;
      renderAvatarInto($('nav-avatar'), getCurrentAvatarPerson());
      renderAvatarInto($('bottom-nav-avatar'), getCurrentAvatarPerson());
    } else if ($('bottom-nav-avatar')) {
      $('bottom-nav-avatar').className = 'mini-avatar bottom-nav-avatar';
      $('bottom-nav-avatar').removeAttribute('style');
      $('bottom-nav-avatar').textContent = '👤';
    }
    renderRoadmapVotes();
    syncBottomNav();
    syncFriendsBadge();
    if (currentSection === 'friends') loadFriendsPage();
  }

  function openAuth(trigger) {
    $('auth-error').hidden = true;
    $('auth-form').reset();
    if (!resumeAfterAuth) $('auth-subtitle').textContent = 'После входа черновик и баланс Граблей сохранятся.';
    openDialog('auth-overlay', trigger);
  }

  function userMatches(u, login) {
    return Boolean(u && (String(u.login) === String(login) || String(u.username) === String(login)));
  }

  async function doAuth(register) {
    const login = $('auth-login').value.trim();
    const password = $('auth-password').value;
    const errorEl = $('auth-error');
    const fail = (msg) => { errorEl.textContent = msg; errorEl.hidden = false; };
    errorEl.hidden = true;
    if (!login || !/^[\p{L}\p{N}._-]+$/u.test(login)) { fail('Логин: буквы, цифры, точка, дефис или _.'); return; }
    if (!password) { fail('Введите пароль.'); return; }

    const submitBtns = [$('auth-submit'), $('auth-register')];
    submitBtns.forEach((b) => { b.disabled = true; });
    try {
      let user = null;
      try {
        if (register) {
          const existing = await api(`users?select=login,username&or=(login.eq.${encodeURIComponent(login)},username.eq.${encodeURIComponent(login)})&limit=1`);
          if (Array.isArray(existing) && existing.length) { fail('Такой логин уже занят.'); return; }
          const rows = await api('users', {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({ login, username: login, password, balance: 100 }),
          });
          user = Array.isArray(rows) ? rows[0] : null;
          if (!user) throw new Error('Сервер не вернул созданный профиль.');
          remoteOnline = true;
        } else {
          const rows = await api(`users?login=eq.${encodeURIComponent(login)}&password=eq.${encodeURIComponent(password)}&limit=1`);
          user = Array.isArray(rows) && rows[0] ? rows[0] : null;
          if (!user) {
            const alt = await api(`users?username=eq.${encodeURIComponent(login)}&password=eq.${encodeURIComponent(password)}&limit=1`);
            user = Array.isArray(alt) && alt[0] ? alt[0] : null;
          }
          if (!user || !userMatches(user, login)) { fail('Неверный логин или пароль.'); return; }
          remoteOnline = true;
        }
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        user = await localAuth(register, login, password, fail);
        if (!user) return;
      }

      // Переносим гостевой черновик в аккаунт, если у пользователя ещё нет своего.
      const guestDraft = storage.get('krashtest_draft_v2:guest', null);
      if (guestDraft && !loadDraftForUser(user)) storage.set(`krashtest_draft_v2:${user.id || user.login}`, guestDraft);

      currentUser = stripSensitiveUser(user);
      storage.set(KEYS.user, currentUser);
      closeDialog('auth-overlay');
      updateAuthUI();
      await fetchRemote();
      renderCards();
      showToast(register ? 'Добро пожаловать! На балансе 100 Граблей 🌾' : `С возвращением, ${currentUser.login}!`);

      if (currentSection === 'profile') loadProfile();
      if (resumeAfterAuth) {
        resumeAfterAuth = false;
        if ($('submit-overlay').hidden) openSubmitDialog({ resumeDraft: true });
        else { openDialog('submit-overlay'); refreshFormUI(); }
        showToast('Черновик на месте — проверьте шаг 2 и нажмите «Отправить на проверку».');
      } else if (activeDetailId) {
        refreshOpenDetail();
      }
    } catch (err) {
      fail(`Не удалось выполнить вход: ${err.message}`);
    } finally {
      submitBtns.forEach((b) => { b.disabled = false; });
    }
  }

  function loadDraftForUser(user) {
    return storage.get(`krashtest_draft_v2:${user.id || user.login}`, null);
  }

  async function localAuth(register, login, password, fail) {
    const users = storage.get(KEYS.localUsers, {});
    if (register) {
      if (users[login]) { fail('Такой логин уже занят в локальном режиме.'); return null; }
      const passwordHash = await hashPassword(password);
      const u = {
        id: `local_u_${Date.now()}`,
        login,
        username: login,
        ...(passwordHash ? { passwordHash } : { password }),
        balance: 100,
        created_at: new Date().toISOString(),
      };
      users[login] = u;
      storage.set(KEYS.localUsers, users);
      return u;
    }
    const u = users[login];
    if (!u) { fail('Локальный аккаунт не найден. Нажмите «Зарегистрироваться».'); return null; }
    if (u.passwordHash) {
      const hash = await hashPassword(password);
      if (hash !== u.passwordHash) { fail('Неверный логин или пароль.'); return null; }
    } else if (u.password !== password) {
      fail('Неверный логин или пароль.'); return null;
    }
    return u;
  }

  async function logout() {
    if (!currentUser) return;
    if (formTouched && !editingId && !isFormEmpty()) saveDraft({ silent: true });
    const ok = await askConfirm({
      title: 'Выйти из аккаунта?',
      text: 'Точно хотите выйти? Черновики и избранное останутся на этом устройстве — войти снова можно в любой момент.',
      confirmText: 'Да, выйти',
      cancelText: 'Остаться',
      danger: true,
    });
    if (!ok) return;
    performLogout();
  }

  function performLogout() {
    avatarSaveSeq++;
    currentUser = null;
    friendRemoteCache = [];
    storage.remove(KEYS.user);
    closeDialog('avatar-overlay', { restoreFocus: false });
    friendsSubView = 'main';
    updateAuthUI();
    closeSidebar();
    renderCards();
    if (currentSection === 'profile') {
      if (activeProfileLogin) loadProfile(activeProfileLogin);
      else loadProfile();
    }
    if (currentSection === 'friends') renderFriendsPage();
    refreshOpenDetail();
    showToast('Вы вышли из аккаунта');
  }

  // === ПРОФИЛЬ, АНАЛИТИКА, ДОСТИЖЕНИЯ, ДРУЗЬЯ ===
  function extractLogin(input) {
    const raw = String(input || '').trim();
    if (!raw) return '';
    try {
      const url = new URL(raw, window.location.href);
      const match = url.pathname.match(/\/u\/([^/]+)/) || url.hash.match(/#u=([^&]+)/);
      if (match) return decodeURIComponent(match[1]);
    } catch { /* не URL — значит логин */ }
    return raw.replace(/^@/, '').split(/[\s/]/)[0];
  }

  async function openProfile(login, { push = true } = {}) {
    for (const d of [...dialogStack].reverse()) closeDialog(d.id, { restoreFocus: false });
    closeSidebar();
    const target = login && login !== currentUser?.login ? login : null;
    showSection('profile');
    if (push) pushUrl(target ? `u/${encodeURIComponent(target)}` : 'profile');
    window.scrollTo({ top: 0, behavior: 'auto' });
    await loadProfile(target);
  }

  async function loadProfile(otherLogin = null) {
    const isOther = Boolean(otherLogin && otherLogin !== currentUser?.login);
    activeProfileLogin = isOther ? otherLogin : null;
    const guest = $('profile-guest');
    const body = $('profile-body');

    if (!isOther && !currentUser) {
      guest.hidden = false;
      body.hidden = true;
      updatePageMeta(null);
      return;
    }
    guest.hidden = true;
    body.hidden = false;
    $('profile-own-only').hidden = isOther;
    $('profile-public-view').hidden = !isOther;
    $('profile-logout').hidden = isOther || !currentUser;
    $('profile-copy-link').hidden = isOther;

    const targetLogin = isOther ? otherLogin : currentUser.login;
    let userData = {};
    let remoteFriendsCount = null;

    if (isOther) {
      await ensureAuthorProfile(targetLogin);
      userData = publicProfiles[targetLogin] || {};
      if (!userData._loadedRemote && !userData.login) {
        // Возможно, локальный пользователь в этом браузере
        const localUser = storage.get(KEYS.localUsers, {})[targetLogin];
        if (localUser) userData = stripSensitiveUser(localUser);
      }
    } else {
      const cachedOwn = { ...(storage.get(KEYS.localUsers, {})[currentUser.login] || {}), ...(publicProfiles[currentUser.login] || {}) };
      userData = { ...cachedOwn, ...currentUser };
      if (!userData.bio && cachedOwn.bio) userData.bio = cachedOwn.bio;
      if (!userData.display_name && (cachedOwn.display_name || cachedOwn.displayName)) userData.display_name = cachedOwn.display_name || cachedOwn.displayName;
      if (isRemoteUser() && remoteOnline) {
        try {
          const rows = await api(`users?id=eq.${encodeURIComponent(currentUser.id)}&limit=1`);
          if (Array.isArray(rows) && rows[0]) {
            userData = { ...userData, ...stripSensitiveUser(rows[0]) };
            currentUser.balance = userData.balance ?? currentUser.balance;
            storage.set(KEYS.user, currentUser);
            updateAuthUI();
          }
        } catch { /* используем локальную копию */ }
      }
    }

    if ((isOther && activeProfileLogin !== otherLogin) || (!isOther && activeProfileLogin !== null)) return;

    const career = isOther ? {} : loadCareerProfile();
    const mergedCareer = isOther ? userData : {
      displayName: career.displayName ?? userData.display_name ?? '',
      specialization: career.specialization ?? userData.specialization ?? '',
      grade: career.grade ?? userData.grade ?? '',
      github: career.github ?? userData.github ?? '',
      telegram: career.telegram ?? userData.telegram ?? '',
      linkedin: career.linkedin ?? userData.linkedin ?? '',
      resume: career.resume ?? userData.resume ?? '',
      openToWork: career.openToWork ?? Boolean(userData.open_to_work),
      verifiedRequested: career.verifiedRequested ?? Boolean(userData.verified_requested),
      avatarUrl: career.avatarUrl ?? userData.avatar_url ?? '',
      avatarEmoji: career.avatarEmoji ?? userData.avatar_emoji ?? '',
    };
    activeProfileData = { ...userData, career: mergedCareer, login: targetLogin };

    const displayName = mergedCareer.displayName || userData.display_name || targetLogin;
    const role = [mergedCareer.specialization, mergedCareer.grade].filter(Boolean).join(' · ');
    $('profile-eyebrow').textContent = isOther ? 'Публичный профиль участника' : 'Мой профиль';
    $('profile-title').textContent = displayName;
    const profileAvatarPerson = isOther
      ? {
          name: displayName,
          login: targetLogin,
          avatarUrl: mergedCareer.avatarUrl ?? mergedCareer.avatar_url ?? '',
          avatarEmoji: mergedCareer.avatarEmoji ?? mergedCareer.avatar_emoji ?? '',
        }
      : getCurrentAvatarPerson();
    renderAvatarInto($('profile-avatar'), profileAvatarPerson);
    $('profile-avatar').disabled = isOther;
    $('profile-avatar').classList.toggle('is-editable', !isOther);
    $('profile-avatar').setAttribute('aria-label', isOther ? `Аватар участника ${displayName}` : 'Изменить аватар');
    $('profile-avatar-badge').hidden = isOther;
    $('profile-edit-avatar-btn').hidden = isOther;
    $('profile-login').textContent = targetLogin;
    $('profile-copy-login').setAttribute('aria-label', `Скопировать логин ${targetLogin}`);
    $('profile-copy-feedback').textContent = '';
    $('profile-copy-login').classList.remove('is-copied');
    $('profile-role-line').hidden = !role;
    $('profile-role-line').textContent = role;
    $('profile-created').textContent = formatDateShort(userData.created_at) || '—';

    const userStories = baseFailureList().filter((f) => isOther
      ? (!f.anonymous && f.userLogin === targetLogin && f.status === 'approved')
      : isOwner(f));
    const approvedStories = userStories.filter((f) => f.status === 'approved');
    $('profile-failures').textContent = approvedStories.length;
    $('profile-likes').textContent = formatNumber(approvedStories.reduce((s, f) => s + f.likes, 0));

    if (remoteOnline) {
      try {
        const friends = await api(`friends?select=id,status&or=(and(user_login.eq.${encodeURIComponent(targetLogin)},status.eq.accepted),and(friend_login.eq.${encodeURIComponent(targetLogin)},status.eq.accepted))`);
        if (Array.isArray(friends)) remoteFriendsCount = friends.length;
      } catch { /* локальный подсчёт ниже */ }
    }
    const localFriendsCount = countAcceptedFriends(targetLogin);
    $('profile-friends').textContent = remoteFriendsCount !== null ? Math.max(remoteFriendsCount, localFriendsCount) : localFriendsCount;

    syncProfileFriendButton(targetLogin, isOther);

    const openToWork = Boolean(mergedCareer.openToWork ?? mergedCareer.open_to_work);
    $('profile-offer-job').hidden = !(isOther && openToWork);
    $('profile-offer-job').dataset.login = targetLogin;

    if (!isOther) {
      $('profile-bio').value = userData.bio || career.bio || '';
      $('profile-counter').textContent = formatNumber($('profile-bio').value.length);
      $('profile-display-name').value = mergedCareer.displayName || '';
      $('profile-specialization').value = mergedCareer.specialization || '';
      $('profile-grade').value = mergedCareer.grade || '';
      $('profile-github').value = mergedCareer.github || '';
      $('profile-telegram').value = mergedCareer.telegram || '';
      $('profile-linkedin').value = mergedCareer.linkedin || '';
      $('profile-resume').value = mergedCareer.resume || '';
      $('profile-open-to-work').checked = Boolean(mergedCareer.openToWork);
      $('profile-verified').checked = Boolean(mergedCareer.verifiedRequested);
      $('profile-status').textContent = '';
      renderAuthorAnalytics(userStories);
      $('profile-stories-panel').hidden = true;
      syncFriendsBadge();
      if (remoteOnline) refreshFriendCache().then((changed) => { if (changed && !disposed) syncFriendsBadge(); });
    } else {
      $('profile-bio-view').textContent = userData.bio || 'Участник пока не добавил описание.';
      renderCareerView(mergedCareer);
      $('profile-stories-panel').hidden = approvedStories.length === 0;
      $('profile-stories').innerHTML = approvedStories.map((f) => failureCardHtml(f)).join('');
      document.title = `${displayName} — профиль в КРАШТЕСТЕ`;
      if (currentUser && remoteOnline) {
        refreshFriendCache().then((changed) => {
          if (changed && !disposed && activeProfileLogin === targetLogin) syncProfileFriendButton(targetLogin, true);
        });
      }
    }

    renderAchievements(approvedStories.length, approvedStories);
  }

  function syncProfileFriendButton(targetLogin, isOther = Boolean(activeProfileLogin)) {
    const addFriendBtn = $('profile-add-friend');
    if (!isOther || !currentUser || currentUser.login === targetLogin) {
      addFriendBtn.hidden = true;
      return;
    }
    addFriendBtn.hidden = false;
    addFriendBtn.dataset.login = targetLogin;
    const state = friendButtonState(targetLogin);
    addFriendBtn.dataset.action = state.kind === 'incoming' ? 'accept-friend' : 'add-friend';
    if (state.id) addFriendBtn.dataset.requestId = state.id;
    else delete addFriendBtn.dataset.requestId;
    addFriendBtn.disabled = state.kind === 'friends' || state.kind === 'outgoing';
    addFriendBtn.className = state.kind === 'can_add' || state.kind === 'incoming' ? 'btn btn-primary' : 'btn btn-outline';
    addFriendBtn.textContent = state.kind === 'friends' ? '✓ Вы друзья' : state.kind === 'outgoing' ? 'Заявка отправлена' : state.kind === 'incoming' ? 'Принять заявку' : '＋ Добавить в друзья';
  }

  function renderCareerView(career) {
    const role = [career.specialization, career.grade].filter(Boolean).join(' · ');
    const open = Boolean(career.openToWork ?? career.open_to_work);
    const links = [
      normalizeUrl(career.github) ? { label: 'GitHub', href: normalizeUrl(career.github) } : null,
      telegramHandle(career.telegram) ? { label: `Telegram · @${telegramHandle(career.telegram)}`, href: `https://t.me/${telegramHandle(career.telegram)}` } : null,
      normalizeUrl(career.linkedin) ? { label: 'LinkedIn', href: normalizeUrl(career.linkedin) } : null,
      normalizeUrl(career.resume) ? { label: 'Резюме', href: normalizeUrl(career.resume) } : null,
    ].filter(Boolean);
    $('career-view').innerHTML = `${role ? `<p><strong>${escapeHtml(role)}</strong></p>` : ''}
      ${open ? '<p><span class="open-badge">Открыт(а) к предложениям о работе</span></p>' : ''}
      ${links.length ? `<div class="career-links">${links.map((l) => `<a class="career-link" href="${escapeHtml(l.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)} ↗</a>`).join('')}</div>` : ''}
      ${!role && !open && !links.length ? '<p class="form-note align-left" style="margin:0">Участник пока не заполнил карьерные поля.</p>' : ''}`;
  }

  function renderAchievements(count, failures) {
    const discussed = failures.reduce((sum, f) => sum + (f.commentsCount || 0), 0) >= 3;
    const popular = failures.some((f) => f.likes >= 10);
    const items = [
      { icon: '🪜', title: 'Первые грабли', desc: 'Первый опубликованный разбор', unlocked: count > 0 },
      { icon: '💬', title: 'Точка обсуждения', desc: 'Под вашими историями появилось 3 комментария', unlocked: discussed },
      { icon: '❤️', title: 'Полезный опыт', desc: 'История собрала 10 отметок «Полезный урок»', unlocked: popular },
    ];
    $('achievements-hint').textContent = count === 0 ? 'Появится после первого опубликованного провала' : '';
    $('achievement-list').innerHTML = items.map((a, i) => `<div class="achievement ${a.unlocked ? 'is-unlocked' : 'is-locked'}"${!a.unlocked ? ' title="Появится после первого опубликованного провала"' : ''}>
      <span class="achievement-icon" aria-hidden="true">${a.icon}</span>
      <div><strong>${escapeHtml(a.title)}</strong><small>${escapeHtml(a.desc)}</small></div>
      <span class="achievement-state">${a.unlocked ? 'Получено' : (count === 0 && i === 0 ? 'Появится после первого провала' : 'Закрыто 🔒')}</span>
    </div>`).join('');
  }

  function renderAuthorAnalytics(stories) {
    const localComments = storage.get(KEYS.localComments, []) || [];
    const localDonations = storage.get(KEYS.donations, []) || [];
    const storyIds = new Set(stories.map((f) => f.id));
    const views = stories.reduce((s, f) => s + f.views, 0);
    const likes = stories.reduce((s, f) => s + f.likes, 0);
    const comments = stories.reduce((s, f) => s + Math.max(f.commentsCount, localComments.filter((c) => String(c.failure_id) === f.id).length), 0);
    const donations = stories.reduce((s, f) => s + Math.max(f.donationsTotal, localDonations.filter((d) => String(d.failure_id) === f.id).reduce((sum, d) => sum + (Number(d.amount) || 0), 0)), 0);

    $('author-analytics').innerHTML = [
      { value: views, label: 'Просмотров' },
      { value: likes, label: 'Полезных реакций' },
      { value: comments, label: 'Комментариев' },
      { value: donations, label: 'Подарено 🌾' },
    ].map((m) => `<div class="analytics-metric"><strong>${formatNumber(m.value)}</strong><span>${escapeHtml(m.label)}</span></div>`).join('');

    if (!storyIds.size) {
      $('author-analytics-list').innerHTML = '<div class="friends-empty"><span>Здесь пока тихо. Добавьте первый разбор на главной или в «Музее провалов» — здесь появится статистика по просмотрам, реакциям и поддержке.</span></div>';
      return;
    }
    $('author-analytics-list').innerHTML = sortFailures(stories).map((f) => {
      const cCount = Math.max(f.commentsCount, localComments.filter((c) => String(c.failure_id) === f.id).length);
      return `<button type="button" class="analytics-row" data-action="${f.status === 'approved' ? 'open-detail' : 'edit-failure'}" data-id="${escapeHtml(f.id)}">
        <span class="analytics-row-title">${f.status === 'pending' ? '⏳ ' : ''}${escapeHtml(f.title)}</span>
        <span class="analytics-row-metrics">👁 ${formatNumber(f.views)} · ❤️ ${formatNumber(f.likes)} · 💬 ${formatNumber(cCount)}</span>
      </button>`;
    }).join('');
  }

  async function saveProfile() {
    if (!currentUser) return;
    const status = $('profile-status');
    status.classList.remove('is-error');
    const prevCareer = loadCareerProfile();
    const career = {
      ...prevCareer,
      displayName: $('profile-display-name').value.trim(),
      specialization: $('profile-specialization').value.trim(),
      grade: $('profile-grade').value.trim(),
      github: $('profile-github').value.trim(),
      telegram: $('profile-telegram').value.trim(),
      linkedin: $('profile-linkedin').value.trim(),
      resume: $('profile-resume').value.trim(),
      openToWork: $('profile-open-to-work').checked,
      verifiedRequested: $('profile-verified').checked,
      avatarUrl: normalizeAvatarUrl(prevCareer.avatarUrl ?? currentUser.avatar_url ?? ''),
      avatarEmoji: normalizeAvatarEmoji(prevCareer.avatarEmoji ?? currentUser.avatar_emoji ?? ''),
    };
    for (const key of ['github', 'linkedin', 'resume']) {
      const raw = career[key];
      if (raw && !normalizeUrl(raw)) {
        status.textContent = 'Проверьте ссылку: допустимы только http:// или https:// адреса.';
        status.classList.add('is-error');
        $(`profile-${key}`).focus();
        return;
      }
    }
    career.github = normalizeUrl(career.github);
    career.linkedin = normalizeUrl(career.linkedin);
    career.resume = normalizeUrl(career.resume);
    career.telegram = telegramHandle(career.telegram) || career.telegram.replace(/^@/, '');
    storage.set(careerKey(), career);

    const bio = $('profile-bio').value.trim();
    const remotePatch = {
      bio,
      display_name: career.displayName || null,
      specialization: career.specialization || null,
      grade: career.grade || null,
      github: career.github || null,
      telegram: career.telegram || null,
      linkedin: career.linkedin || null,
      resume: career.resume || null,
      open_to_work: career.openToWork,
      verified_requested: career.verifiedRequested,
    };
    remotePatch.avatar_url = career.avatarUrl || null;
    remotePatch.avatar_emoji = career.avatarUrl ? null : (career.avatarEmoji || null);
    let synced = false;
    if (isRemoteUser() && remoteOnline) {
      try {
        await apiWithColumnFallback(`users?id=eq.${encodeURIComponent(currentUser.id)}`, { method: 'PATCH', body: JSON.stringify(remotePatch) },
          ['display_name', 'specialization', 'grade', 'github', 'telegram', 'linkedin', 'resume', 'open_to_work', 'verified_requested', 'avatar_url', 'avatar_emoji']);
        synced = true;
      } catch { /* статус ниже */ }
    }
    currentUser = {
      ...currentUser,
      bio,
      display_name: career.displayName || null,
      avatar_url: career.avatarUrl || null,
      avatar_emoji: career.avatarUrl ? null : (career.avatarEmoji || null),
    };
    storage.set(KEYS.user, currentUser);
    publicProfiles[currentUser.login] = {
      ...(publicProfiles[currentUser.login] || {}),
      login: currentUser.login,
      bio,
      displayName: career.displayName,
      specialization: career.specialization,
      grade: career.grade,
      github: career.github,
      telegram: career.telegram,
      linkedin: career.linkedin,
      resume: career.resume,
      openToWork: career.openToWork,
      avatarUrl: career.avatarUrl,
      avatarEmoji: career.avatarUrl ? '' : career.avatarEmoji,
    };
    persistPublicProfiles();
    const localUsers = storage.get(KEYS.localUsers, {});
    if (localUsers[currentUser.login]) {
      Object.assign(localUsers[currentUser.login], {
        bio,
        display_name: career.displayName || null,
        avatar_url: career.avatarUrl || null,
        avatar_emoji: career.avatarUrl ? null : (career.avatarEmoji || null),
      });
      storage.set(KEYS.localUsers, localUsers);
    }
    status.textContent = synced
      ? 'Профиль сохранён ✓'
      : 'Сохранено в этом браузере. Для показа карьерных полей другим пользователям нужна серверная синхронизация.';
    const savedMessage = status.textContent;
    updateAuthUI();
    renderCards();
    refreshOpenDetail();
    await loadProfile();
    status.textContent = savedMessage;
  }

  function countAcceptedFriends(login) {
    const all = [...(storage.get(KEYS.localFriends, []) || []), ...friendRemoteCache];
    return new Set(all.filter((r) => r.status === 'accepted' && (r.user_login === login || r.friend_login === login))
      .map((r) => r.user_login === login ? r.friend_login : r.user_login)).size;
  }

  async function refreshFriendCache() {
    if (!currentUser?.login || !remoteOnline) return false;
    try {
      const rows = await api(`friends?select=id,user_login,friend_login,status&or=(user_login.eq.${encodeURIComponent(currentUser.login)},friend_login.eq.${encodeURIComponent(currentUser.login)})&limit=100`);
      if (Array.isArray(rows)) {
        const changed = JSON.stringify(rows) !== JSON.stringify(friendRemoteCache);
        friendRemoteCache = rows;
        return changed;
      }
    } catch { /* локальный режим друзей */ }
    return false;
  }

  async function localUserExists(login) {
    if (storage.get(KEYS.localUsers, {})[login]) return true;
    if (getDemoFailures().some((f) => f.user_login === login) && !remoteOnline) return true;
    if (publicProfiles[login]?.login) return true;
    if (!remoteOnline) return false;
    try {
      const rows = await api(`users?login=eq.${encodeURIComponent(login)}&select=login&limit=1`);
      return Array.isArray(rows) && rows.length > 0;
    } catch { return false; }
  }

  async function sendFriendRequest(rawInput) {
    if (!currentUser) { openAuth(); return false; }
    const targetLogin = extractLogin(rawInput);
    if (!targetLogin) { showToast('Укажите логин или ссылку на профиль друга.', 'error'); return false; }
    if (targetLogin === currentUser.login) { showToast('Нельзя добавить в друзья самого себя.', 'error'); return false; }

    await refreshFriendCache();
    const state = friendButtonState(targetLogin);
    if (state.kind === 'friends') { showToast('Вы уже друзья.'); return false; }
    if (state.kind === 'outgoing') { showToast('Заявка уже отправлена.'); return false; }
    if (state.kind === 'incoming') {
      await respondFriendRequest(state.id, true, targetLogin);
      return true;
    }
    if (!(await localUserExists(targetLogin))) {
      showToast('Пользователь с таким логином не найден. Проверьте цифры или попросите ссылку на профиль.', 'error');
      return false;
    }

    const record = { id: `local_fr_${Date.now()}`, user_login: currentUser.login, friend_login: targetLogin, status: 'pending', created_at: new Date().toISOString() };
    if (remoteOnline) {
      try {
        const rows = await api('friends', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ user_login: currentUser.login, friend_login: targetLogin, status: 'pending' }),
        });
        if (Array.isArray(rows) && rows[0]) friendRemoteCache.push(rows[0]);
      } catch { /* сохраняем локально */ }
    }
    const localList = storage.get(KEYS.localFriends, []);
    localList.push(record);
    storage.set(KEYS.localFriends, localList);
    showToast(`Заявка в друзья отправлена: ${targetLogin}`);
    syncFriendsBadge();
    if (currentSection === 'profile') loadProfile(activeProfileLogin);
    if (currentSection === 'friends') loadFriendsPage();
    refreshOpenDetail();
    return true;
  }

  function openAvatarDialog(trigger = null) {
    if (!currentUser) {
      $('auth-subtitle').textContent = 'Войдите или зарегистрируйтесь, чтобы поставить аватар профиля.';
      openAuth(trigger || $('profile-edit-avatar-btn'));
      return;
    }
    renderAvatarDialog();
    openDialog('avatar-overlay', trigger || $('profile-edit-avatar-btn'));
  }

  function renderAvatarDialog() {
    const person = getCurrentAvatarPerson();
    const p = avatarParts(person);
    renderAvatarInto($('avatar-modal-preview'), person);
    $('avatar-modal-name').textContent = `${person.name} (@${person.login})`;
    const grid = $('avatar-emoji-grid');
    grid.innerHTML = AVATAR_EMOJIS.map((emoji) => {
      const selected = !p.url && p.emoji === emoji;
      return `<button type="button" class="emoji-option${selected ? ' is-selected' : ''}" data-emoji="${emoji}" aria-label="Поставить аватар ${emoji}" aria-pressed="${selected}">${emoji}</button>`;
    }).join('');
    const hasCustom = Boolean(p.url || p.emoji);
    $('avatar-remove-btn').disabled = !hasCustom;
  }

  function setAvatarStatus(text, isError = false) {
    const el = $('avatar-status');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('is-error', Boolean(isError));
  }

  function setAvatarBusy(busy) {
    $('avatar-upload-btn').disabled = busy;
    $('avatar-remove-btn').disabled = busy;
    $('avatar-emoji-grid').querySelectorAll('button').forEach((b) => { b.disabled = busy; });
    $('avatar-upload-btn').textContent = busy ? 'Загружаем…' : '⬆ Загрузить фото';
  }

  async function readImageDimensions(file) {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(file);
      return { width: bmp.width, height: bmp.height, source: bmp, close: () => bmp.close?.() };
    }
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('read'));
      reader.readAsDataURL(file);
    });
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('decode'));
      img.src = dataUrl;
    });
    return { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, source: img, close: () => {} };
  }

  async function prepareAvatarDataUrl(file) {
    if (!file) throw new Error('EMPTY');
    const isGif = file.type === 'image/gif';
    if (isGif && file.size <= MAX_AVATAR_GIF_BYTES) {
      const raw = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('READ'));
        reader.readAsDataURL(file);
      });
      const normalized = normalizeAvatarUrl(raw);
      if (normalized) return normalized;
    }
    const bitmap = await readImageDimensions(file);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext?.('2d');
      if (!ctx || typeof canvas.toDataURL !== 'function') {
        throw new Error('NO_CANVAS');
      }
      const side = Math.min(bitmap.width, bitmap.height);
      const sx = Math.max(0, Math.floor((bitmap.width - side) / 2));
      const sy = Math.max(0, Math.floor((bitmap.height - side) / 2));
      ctx.drawImage(bitmap.source, sx, sy, side, side, 0, 0, 256, 256);
      let out = '';
      for (const quality of [0.82, 0.68, 0.5]) {
        out = canvas.toDataURL('image/webp', quality);
        if (out.startsWith('data:image/webp') && out.length <= MAX_AVATAR_DATA_CHARS) break;
        if (out.length > MAX_AVATAR_DATA_CHARS) out = canvas.toDataURL('image/jpeg', quality);
        if (out.length <= MAX_AVATAR_DATA_CHARS) break;
      }
      const normalized = normalizeAvatarUrl(out);
      if (!normalized) throw new Error('TOO_LARGE');
      return normalized;
    } finally {
      bitmap.close?.();
    }
  }

  async function uploadAvatarImage(file) {
    if (!isRemoteUser() || !remoteOnline) return '';
    const basePath = `${encodeURIComponent(currentUser.id)}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let blob = file;
    if (file.type !== 'image/gif') {
      const canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 256;
      const bitmap = await readImageDimensions(file);
      try {
        const ctx = canvas.getContext?.('2d');
        if (!ctx || typeof canvas.toBlob !== 'function') return '';
        const side = Math.min(bitmap.width, bitmap.height);
        ctx.drawImage(bitmap.source, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
        blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));
        if (!blob) return '';
      } finally {
        bitmap.close?.();
      }
    }
    const mimeToExt = { 'image/webp': 'webp', 'image/png': 'png', 'image/gif': 'gif' };
    const uploadType = ['image/webp', 'image/png', 'image/gif', 'image/jpeg'].includes(blob.type) ? blob.type : 'image/jpeg';
    const uploadPath = `${basePath}.${mimeToExt[uploadType] || 'jpg'}`;
    for (const bucket of ['avatars', 'failure-photos']) {
      try {
        const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${uploadPath}`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
            'Content-Type': uploadType,
            'x-upsert': 'true',
          },
          body: blob,
        });
        if (res.ok) return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${uploadPath}`;
      } catch { /* пробуем следующий бакет */ }
    }
    return '';
  }

  function applyAvatarLocally(url, emoji) {
    const cleanUrl = normalizeAvatarUrl(url);
    const cleanEmoji = cleanUrl ? '' : normalizeAvatarEmoji(emoji);
    const prevCareer = loadCareerProfile();
    storage.set(careerKey(), { ...prevCareer, avatarUrl: cleanUrl, avatarEmoji: cleanEmoji });
    currentUser = {
      ...currentUser,
      avatar_url: cleanUrl || null,
      avatar_emoji: cleanUrl ? null : (cleanEmoji || null),
    };
    storage.set(KEYS.user, currentUser);
    publicProfiles[currentUser.login] = {
      ...(publicProfiles[currentUser.login] || {}),
      ...stripSensitiveUser(currentUser),
      login: currentUser.login,
      displayName: prevCareer.displayName || currentUser.display_name || currentUser.login,
      avatarUrl: cleanUrl,
      avatarEmoji: cleanEmoji,
      _loadedRemote: true,
    };
    persistPublicProfiles();
    const localUsers = storage.get(KEYS.localUsers, {});
    if (localUsers[currentUser.login]) {
      localUsers[currentUser.login].avatar_url = cleanUrl || null;
      localUsers[currentUser.login].avatar_emoji = cleanUrl ? null : (cleanEmoji || null);
      storage.set(KEYS.localUsers, localUsers);
    }
    updateAuthUI();
    if (currentSection === 'failures') renderCards();
    if (currentSection === 'profile') loadProfile(activeProfileLogin || null);
    refreshOpenDetail();
    if (!$('avatar-overlay').hidden) renderAvatarDialog();
  }

  async function commitAvatar({ url = '', emoji = '', file = null }) {
    if (!currentUser) return;
    const seq = ++avatarSaveSeq;
    const userId = currentUser.id;
    applyAvatarLocally(url, emoji);
    setAvatarStatus('Сохранено локально. Синхронизируем…');
    let finalUrl = url;
    let syncOk = false;
    if (isRemoteUser() && remoteOnline) {
      try {
        if (file && url.startsWith('data:')) {
          setAvatarStatus('Сохранено. Загружаем фото в облако…');
          const publicUrl = await uploadAvatarImage(file);
          if (publicUrl) finalUrl = publicUrl;
        }
        if (seq !== avatarSaveSeq || !currentUser || String(currentUser.id) !== String(userId)) return;
        if (finalUrl !== url) applyAvatarLocally(finalUrl, '');
        await apiWithColumnFallback(`users?id=eq.${encodeURIComponent(userId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ avatar_url: finalUrl || null, avatar_emoji: finalUrl ? null : (emoji || null) }),
        }, ['avatar_url', 'avatar_emoji']);
        syncOk = true;
      } catch { /* остаётся локально */ }
    }
    if (seq !== avatarSaveSeq || !currentUser || String(currentUser.id) !== String(userId)) return;
    setAvatarStatus(syncOk ? 'Аватар сохранён ✓' : 'Сохранено на этом устройстве (облако недоступно)');
  }

  async function handleAvatarFile(file) {
    if (!currentUser) return;
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      setAvatarStatus('Выберите изображение PNG, JPG, WebP или GIF.', true);
      return;
    }
    if (file.size > MAX_AVATAR_INPUT_BYTES) {
      setAvatarStatus('Файл больше 8 МБ — выберите фото поменьше.', true);
      return;
    }
    setAvatarBusy(true);
    setAvatarStatus('Обрезаем и сжимаем фото…');
    try {
      const dataUrl = await prepareAvatarDataUrl(file);
      if (!currentUser) return;
      await commitAvatar({ url: dataUrl, file });
    } catch (err) {
      const msg = err?.message === 'NO_CANVAS'
        ? 'Браузер не смог обработать фото. Попробуйте другой формат или эмодзи.'
        : 'Не удалось прочитать изображение. Попробуйте другой файл.';
      setAvatarStatus(msg, true);
    } finally {
      if (currentUser) {
        setAvatarBusy(false);
        renderAvatarDialog();
      }
      $('avatar-file-input').value = '';
    }
  }

  function getFriendRelations() {
    const empty = { accepted: [], incoming: [], outgoing: [] };
    if (!currentUser?.login) return empty;
    const me = currentUser.login;
    const all = [...friendRemoteCache, ...(storage.get(KEYS.localFriends, []) || [])];
    const accepted = new Map();
    const incoming = new Map();
    const outgoing = new Map();
    for (const r of all) {
      if (!r || !r.user_login || !r.friend_login) continue;
      if (r.status === 'accepted') {
        if (r.user_login === me && r.friend_login !== me) accepted.set(r.friend_login, r);
        else if (r.friend_login === me && r.user_login !== me) accepted.set(r.user_login, r);
      }
    }
    for (const r of all) {
      if (!r || r.status !== 'pending') continue;
      if (r.friend_login === me && r.user_login !== me && !accepted.has(r.user_login)) incoming.set(r.user_login, r);
      else if (r.user_login === me && r.friend_login !== me && !accepted.has(r.friend_login)) outgoing.set(r.friend_login, r);
    }
    return {
      accepted: [...accepted.entries()].map(([login, r]) => ({ login, record: r })),
      incoming: [...incoming.values()],
      outgoing: [...outgoing.values()],
    };
  }

  function syncFriendsBadge() {
    const count = currentUser ? getFriendRelations().incoming.length : 0;
    for (const id of ['sidebar-friends-badge', 'friends-requests-btn-count']) {
      const badge = $(id);
      if (!badge) continue;
      badge.textContent = count;
      badge.hidden = count === 0;
    }
    $('friends-requests-btn')?.classList.toggle('has-requests', count > 0);
  }

  function friendPerson(login) {
    const p = publicProfiles[login] || {};
    const name = p.displayName || p.display_name || p.name || login;
    return { ...p, login, name };
  }

  function requestPersonHtml(login) {
    const person = friendPerson(login);
    return `<button type="button" class="incoming-request-person" data-action="open-profile" data-login="${escapeHtml(login)}">
      ${avatarHtml(person, 'mini-avatar')}
      <span class="request-person-text">
        <span class="request-person-name">${escapeHtml(person.name)}</span>
        ${person.name !== login ? `<span class="request-person-login">@${escapeHtml(login)}</span>` : ''}
      </span>
    </button>`;
  }

  function incomingRequestItemHtml(r) {
    return `<div class="incoming-request">
      ${requestPersonHtml(r.user_login)}
      <div class="request-row-actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="accept-friend" data-request-id="${escapeHtml(r.id)}" data-login="${escapeHtml(r.user_login)}">Принять</button>
        <button type="button" class="btn btn-outline btn-sm" data-action="decline-friend" data-request-id="${escapeHtml(r.id)}" data-login="${escapeHtml(r.user_login)}">Отклонить</button>
      </div>
    </div>`;
  }

  function outgoingRequestItemHtml(r) {
    return `<div class="incoming-request">
      ${requestPersonHtml(r.friend_login)}
      <div class="request-row-actions">
        <span class="request-pending-label">Ожидает ответа</span>
        <button type="button" class="btn btn-outline btn-sm" data-action="withdraw-friend" data-request-id="${escapeHtml(r.id)}" data-login="${escapeHtml(r.friend_login)}">Отменить</button>
      </div>
    </div>`;
  }

  let friendsLoadSeq = 0;

  function pluralRu(n, one, few, many) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    const word = mod10 === 1 && mod100 !== 11 ? one : (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few : many);
    return `${n} ${word}`;
  }

  function formatFriendActivity(ts) {
    if (!ts) return 'пока без публикаций';
    const diff = Date.now() - ts;
    if (diff >= 0 && diff < 86400000 && new Date(ts).toDateString() === new Date().toDateString()) return 'новое сегодня';
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    if (new Date(ts).toDateString() === yesterday.toDateString()) return 'новое вчера';
    return `обновлено ${formatDateShort(new Date(ts).toISOString()) || formatDate(new Date(ts).toISOString())}`;
  }

  function getFriendFeedData() {
    const { accepted, incoming, outgoing } = getFriendRelations();
    const approved = publicApprovedFailures();
    const byLogin = new Map();
    const photoTiles = [];
    for (const { login, record } of accepted) {
      const stories = approved
        .filter((f) => !f.anonymous && f.userLogin === login)
        .sort((a, b) => dateValue(b) - dateValue(a));
      let photosCount = 0;
      for (const f of stories) {
        photosCount += f.photos.length;
        if (!f.photos.length) continue;
        f.photos.forEach((src, index) => photoTiles.push({ f, src, index, ts: dateValue(f) }));
      }
      const lastTs = stories.length ? dateValue(stories[0]) : 0;
      byLogin.set(login, { login, record, stories, photosCount, lastTs });
    }
    const friends = [...byLogin.values()].sort((a, b) => b.lastTs - a.lastTs || a.login.localeCompare(b.login, 'ru'));
    photoTiles.sort((a, b) => b.ts - a.ts);
    return { friends, incoming, outgoing, photoTiles };
  }

  function renderFriendRequestsView(incoming = [], outgoing = []) {
    const list = $('friends-incoming-list');
    if (!list) return;

    const countEl = $('friends-incoming-count');
    countEl.textContent = incoming.length;
    countEl.hidden = incoming.length === 0;

    if (!incoming.length) {
      list.innerHTML = `<div class="friends-empty">
        <span>Новых заявок нет. Отправьте другу ссылку на свой профиль — после добавления его заявка появится здесь.</span>
        <button type="button" class="btn btn-outline btn-sm" data-action="copy-profile-link">↗ Скопировать ссылку на профиль</button>
      </div>`;
    } else {
      list.innerHTML = incoming.map(incomingRequestItemHtml).join('');
    }

    $('friends-outgoing-panel').hidden = outgoing.length === 0;
    $('friends-outgoing-count').textContent = outgoing.length;
    $('friends-outgoing-page-list').innerHTML = outgoing.map(outgoingRequestItemHtml).join('');
  }

  function switchFriendsSubView(subView, { push = true } = {}) {
    const next = subView === 'requests' ? 'requests' : 'main';
    if (next === 'requests' && !currentUser) { openAuth(); return; }
    haptic(5);
    for (const d of [...dialogStack].reverse()) closeDialog(d.id, { restoreFocus: false });
    friendsSubView = next;
    if (currentSection !== 'friends') showSection('friends');
    else renderFriendsPage();
    if (push) pushUrl(next === 'requests' ? 'friends/requests' : 'friends');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const focusTarget = $(next === 'requests' ? 'friends-requests-title' : 'friends-requests-btn');
    if (focusTarget) {
      if (next === 'requests') focusTarget.setAttribute('tabindex', '-1');
      focusTarget.focus({ preventScroll: true });
    }
  }

  function renderFriendsPage() {
    const guest = $('friends-guest');
    const body = $('friends-body');
    if (!guest || !body) return;
    if (!currentUser) {
      guest.hidden = false;
      body.hidden = true;
      syncFriendsBadge();
      return;
    }
    guest.hidden = true;
    body.hidden = false;

    const isRequests = friendsSubView === 'requests';
    $('friends-main-view').hidden = isRequests;
    $('friends-requests-view').hidden = !isRequests;
    if (currentSection === 'friends') {
      document.title = isRequests ? 'Входящие заявки — КРАШТЕСТ' : 'Друзья — КРАШТЕСТ';
    }

    const { friends, incoming, outgoing, photoTiles } = getFriendFeedData();
    syncFriendsBadge();

    renderFriendRequestsView(incoming, outgoing);
    $('friends-count').textContent = friends.length;
    if (isRequests) return;

    $('friends-outgoing-list').innerHTML = outgoing.length
      ? `<span class="friends-outgoing-label">Ожидают ответа:</span>${outgoing.map((r) => `<button type="button" class="friend-pending-chip" data-action="open-profile" data-login="${escapeHtml(r.friend_login)}">⏳ ${escapeHtml(friendPerson(r.friend_login).name)}</button>`).join('')}`
      : '';
    if (!friends.length) {
      $('friends-list').innerHTML = `<div class="friends-empty">
        <span>Пока список пуст. Вставьте логин друга выше или отправьте ему ссылку на свой профиль — после взаимного добавления здесь появятся его фото и разборы.</span>
        <button type="button" class="btn btn-outline btn-sm" data-action="copy-profile-link">↗ Скопировать ссылку на профиль</button>
      </div>`;
    } else {
      $('friends-list').innerHTML = friends.map((fr) => {
        const person = friendPerson(fr.login);
        const stats = [
          fr.stories.length ? pluralRu(fr.stories.length, 'история', 'истории', 'историй') : 'без историй',
          fr.photosCount ? `${fr.photosCount} фото` : '',
        ].filter(Boolean).join(' · ');
        const hasNew = fr.lastTs && Date.now() - fr.lastTs < 3 * 86400000;
        return `<button type="button" class="friend-row" data-action="open-profile" data-login="${escapeHtml(fr.login)}" data-friend-login="${escapeHtml(fr.login)}">
          ${avatarHtml(person, 'avatar friend-avatar')}
          <span class="friend-row-text">
            <span class="friend-row-name">${escapeHtml(person.name)}${hasNew ? '<span class="friend-online-dot" title="Недавняя публикация" aria-label="Недавняя публикация"></span>' : ''}</span>
            <span class="friend-row-sub">@${escapeHtml(fr.login)} · ${escapeHtml(stats)}</span>
          </span>
          <span class="friend-row-activity${hasNew ? ' is-fresh' : ''}">${escapeHtml(formatFriendActivity(fr.lastTs))}</span>
          <span class="friend-row-arrow" aria-hidden="true">›</span>
        </button>`;
      }).join('');
    }

    const feed = $('friends-feed');
    if (!friends.length) {
      feed.innerHTML = `<div class="friends-empty"><span>Здесь появятся свежие фотографии из опубликованных историй ваших друзей.</span></div>`;
    } else {
      feed.innerHTML = photoTiles.length
        ? `<div class="friends-photo-grid">${photoTiles.map(({ f, src, index, ts }) => {
          const person = friendPerson(f.userLogin);
          return `<button type="button" class="friend-photo-tile" data-action="photo" data-id="${escapeHtml(f.id)}" data-index="${index}" aria-label="Фото от ${escapeHtml(person.name)}: ${escapeHtml(f.title)}">
            <img src="${escapeHtml(src)}" alt="${escapeHtml(f.title)}" loading="lazy">
            <span class="friend-photo-overlay">
              ${avatarHtml(person, 'mini-avatar friend-photo-avatar')}
              <span class="friend-photo-caption"><strong>${escapeHtml(person.name)}</strong><span>${escapeHtml(ts ? (formatCommentTime(new Date(ts).toISOString()) || '') : '')}</span></span>
            </span>
          </button>`;
        }).join('')}</div>`
        : `<div class="friends-empty"><span>Друзья уже в списке, но пока не добавили ни одного фото к своим опубликованным историям.</span></div>`;
    }
  }

  async function loadFriendsPage() {
    const seq = ++friendsLoadSeq;
    renderFriendsPage();
    if (!currentUser) return;
    await refreshFriendCache();
    if (disposed || seq !== friendsLoadSeq) return;
    const { accepted, incoming, outgoing } = getFriendRelations();
    const logins = [
      ...accepted.map((x) => x.login),
      ...incoming.map((r) => r.user_login),
      ...outgoing.map((r) => r.friend_login),
    ];
    await ensureProfilesForLogins(logins);
    if (disposed || seq !== friendsLoadSeq || currentSection !== 'friends') return;
    renderFriendsPage();
  }

  async function respondFriendRequest(requestId, accept, otherLogin) {
    const id = String(requestId);
    if (remoteOnline && isRemoteId(id)) {
      try {
        if (accept) await api(`friends?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'accepted' }) });
        else await api(`friends?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
      } catch { /* обновим локальный список */ }
    }
    friendRemoteCache = accept
      ? friendRemoteCache.map((r) => String(r.id) === id ? { ...r, status: 'accepted' } : r)
      : friendRemoteCache.filter((r) => String(r.id) !== id);
    const localList = (storage.get(KEYS.localFriends, []) || []);
    const updated = accept
      ? localList.map((r) => (String(r.id) === id || (r.user_login === otherLogin && r.friend_login === currentUser?.login)) ? { ...r, status: 'accepted' } : r)
      : localList.filter((r) => String(r.id) !== id && !(r.user_login === otherLogin && r.friend_login === currentUser?.login));
    storage.set(KEYS.localFriends, updated);
    showToast(accept ? 'Заявка принята — теперь вы друзья!' : 'Заявка отклонена');
    if (accept) haptic(8);
    syncFriendsBadge();
    if (currentSection === 'profile') loadProfile(activeProfileLogin);
    if (currentSection === 'friends') loadFriendsPage();
    refreshOpenDetail();
  }

  async function withdrawFriendRequest(requestId, otherLogin) {
    const id = String(requestId);
    if (remoteOnline && isRemoteId(id)) {
      try { await api(`friends?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }); } catch { /* синхронизируем ниже */ }
    }
    friendRemoteCache = friendRemoteCache.filter((r) => String(r.id) !== id);
    const me = currentUser?.login;
    const localList = storage.get(KEYS.localFriends, []) || [];
    storage.set(KEYS.localFriends, localList.filter((r) => String(r.id) !== id && !(r.user_login === me && r.friend_login === otherLogin)));
    showToast('Заявка отменена');
    if (currentSection === 'profile') loadProfile(activeProfileLogin);
    if (currentSection === 'friends') loadFriendsPage();
    refreshOpenDetail();
  }

  let copyLoginTimer = null;
  async function copyLoginAction() {
    const login = $('profile-login').textContent.trim();
    if (!login) return;
    const ok = await copyText(login);
    const btn = $('profile-copy-login');
    const feedback = $('profile-copy-feedback');
    clearTimeout(copyLoginTimer);
    if (ok) {
      btn.classList.add('is-copied');
      feedback.textContent = 'Скопировано ✓';
      copyLoginTimer = setTimeout(() => { btn.classList.remove('is-copied'); feedback.textContent = ''; }, 1800);
    } else {
      showToast(`Не удалось скопировать автоматически. Логин: ${login}`, 'error');
    }
  }

  async function copyProfileLinkAction() {
    const login = currentUser?.login || $('profile-login').textContent.trim();
    if (!login) return;
    const ok = await copyText(profileLink(login));
    showToast(ok ? 'Ссылка на профиль скопирована — друг сможет добавить вас в один клик' : 'Не удалось скопировать ссылку', ok ? 'success' : 'error');
  }

  // === ЛАЙТБОКС ФОТО ===
  function openLightbox(failureId, index) {
    const f = findFailure(failureId);
    const list = f?.photos?.length ? f.photos : (failureId === 'preview' ? photos : []);
    if (!list.length) return;
    lightboxState = { photos: list, index: Math.max(0, Math.min(Number(index) || 0, list.length - 1)), failureId: f ? f.id : null };
    renderLightbox();
    $('photo-lightbox').hidden = false;
    syncBodyLock();
    $('lightbox-close').focus({ preventScroll: true });
  }

  function renderLightbox() {
    const { photos: list, index, failureId } = lightboxState;
    $('lightbox-img').src = list[index];
    $('lightbox-caption').textContent = list.length > 1 ? `${index + 1} / ${list.length}` : '';
    $('lightbox-prev').hidden = list.length < 2;
    $('lightbox-next').hidden = list.length < 2;
    const f = failureId ? findFailure(failureId) : null;
    const meta = $('lightbox-meta');
    const openBtn = $('lightbox-open-story');
    if (f) {
      const author = getAuthorInfo(f);
      meta.textContent = `${author.hidden ? 'Анонимно' : author.name}${f.createdAt ? ` · ${formatCommentTime(f.createdAt) || formatDateShort(f.createdAt) || ''}` : ''}`;
      openBtn.textContent = `${f.title} →`;
      openBtn.title = 'Открыть полный разбор истории';
      openBtn.hidden = false;
    } else {
      meta.textContent = '';
      openBtn.hidden = true;
    }
  }

  function stepLightbox(delta) {
    const len = lightboxState.photos.length;
    if (len < 2) return;
    lightboxState.index = (lightboxState.index + delta + len) % len;
    renderLightbox();
  }

  function closeLightbox() {
    $('photo-lightbox').hidden = true;
    $('lightbox-img').src = '';
    syncBodyLock();
  }

  // === НАВИГАЦИЯ И МАРШРУТЫ ===
  function syncBottomNav() {
    const nav = $('bottom-nav');
    if (!nav) return;
    let activeKey = currentSection;
    if (currentSection === 'fail') activeKey = 'failures';
    if (currentSection === 'failures' && currentView === 'saved') activeKey = 'saved';
    if (currentSection === 'updates' || currentSection === 'friends') activeKey = 'menu';
    nav.querySelectorAll('[data-bottom-nav]').forEach((btn) => {
      const key = btn.dataset.bottomNav;
      const active = key === activeKey;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
      if (key === 'menu') btn.setAttribute('aria-expanded', String($('sidebar').classList.contains('open')));
    });
    const fab = $('mobile-fab');
    if (fab) fab.hidden = !canAddFailureHere();
  }

  function canAddFailureHere() {
    return currentSection === 'home' || (currentSection === 'failures' && currentView !== 'saved');
  }

  function showSection(section) {
    currentSection = section;
    document.body.dataset.section = section;
    const navAddBtn = $('nav-add-btn');
    if (navAddBtn) navAddBtn.hidden = !canAddFailureHere();
    document.querySelectorAll('.site-section').forEach((el) => { el.hidden = el.id !== `section-${section}`; });
    document.querySelectorAll('.sidebar-link[data-section]').forEach((link) => {
      const target = link.dataset.section === 'saved' ? 'failures' : link.dataset.section;
      const active = target === section && (link.dataset.section !== 'saved' || currentView === 'saved');
      link.classList.toggle('active', active && !(link.dataset.section === 'failures' && currentView === 'saved'));
    });
    if (section !== 'fail') {
      if (activeDetailId && detailMode === 'modal' && !$('modal-overlay').hidden) closeDialog('modal-overlay', { restoreFocus: false });
      else { activeDetailId = null; detailMode = null; }
      syncSplitMode();
      updatePageMeta(null);
    }
    if (section === 'failures') renderCards();
    if (section === 'friends') loadFriendsPage();
    syncBottomNav();
  }

  function switchSection(section, { push = true, view = null, friendsView = null } = {}) {
    for (const d of [...dialogStack].reverse()) closeDialog(d.id, { restoreFocus: false });
    const requested = section;
    if (section === 'saved') { view = 'saved'; section = 'failures'; }
    if (!view && section === 'failures' && currentSection !== 'failures') view = 'all';
    if (view) { currentView = view; visibleCount = PAGE_SIZE; syncViewTabs(); }
    if (section === 'profile') { openProfile(null, { push }); return; }
    if (section === 'friends') {
      if (friendsView) friendsSubView = friendsView === 'requests' ? 'requests' : 'main';
      else if (push || currentSection !== 'friends') friendsSubView = 'main';
    }
    const pathBySection = { home: '', failures: 'gallery', updates: 'updates', friends: 'friends' };
    let urlKey = requested === 'saved' ? 'saved' : (pathBySection[section] ?? section);
    if (section === 'friends' && friendsSubView === 'requests') urlKey = 'friends/requests';
    showSection(section);
    if (push) pushUrl(urlKey);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function syncViewTabs() {
    document.body.dataset.view = currentView;
    const navAddBtn = $('nav-add-btn');
    if (navAddBtn) navAddBtn.hidden = !canAddFailureHere();
    document.querySelectorAll('.view-tab').forEach((b) => {
      const active = b.dataset.view === currentView;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    syncBottomNav();
  }

  function routeFromLocation() {
    const path = window.location.pathname.startsWith(APP_BASE)
      ? window.location.pathname.slice(APP_BASE.length).replace(/^\/+|\/+$/g, '')
      : window.location.pathname.replace(/^\/+|\/+$/g, '');
    const hash = window.location.hash.slice(1);

    const failMatch = path.match(/^fail\/([^/]+)$/) || hash.match(/^fail=(.+)$/);
    if (failMatch) { openFailurePage(decodeURIComponent(failMatch[1]), { push: false }); return; }
    const userMatch = path.match(/^u\/([^/]+)$/) || hash.match(/^u=(.+)$/);
    if (userMatch) { openProfile(decodeURIComponent(userMatch[1]), { push: false }); return; }
    if (path === 'profile' || hash === 'profile') { openProfile(null, { push: false }); return; }
    if (path === 'updates' || hash === 'updates') { switchSection('updates', { push: false }); return; }
    if (path === 'gallery' || hash === 'gallery') { switchSection('failures', { push: false }); return; }
    if (path === 'saved' || hash === 'saved') { switchSection('saved', { push: false }); return; }
    if (path === 'friends/requests' || hash === 'friends/requests') { switchSection('friends', { push: false, friendsView: 'requests' }); return; }
    if (path === 'friends' || hash === 'friends') { switchSection('friends', { push: false, friendsView: 'main' }); return; }
    if (hash === 'submit') {
      switchSection('home', { push: false });
      openSubmitDialog();
      return;
    }
    // Обратная совместимость со старыми ссылками вида #123
    if (hash && findFailure(hash)) { openFailurePage(hash, { push: false }); return; }
    if (path === '' || path === 'index.html') {
      if (currentSection !== 'home' || dialogStack.length) switchSection('home', { push: false });
      else showSection('home');
    }
  }

  function openSidebar() {
    $('sidebar').classList.add('open');
    if (window.innerWidth < 1024) $('sidebar-overlay').hidden = false;
    $('menu-toggle').setAttribute('aria-expanded', 'true');
    syncBodyLock();
    syncBottomNav();
    if (currentUser && remoteOnline) refreshFriendCache().then((changed) => { if (changed && !disposed) syncFriendsBadge(); });
  }

  function closeSidebar() {
    const wasOpen = $('sidebar').classList.contains('open') && window.innerWidth < 1024;
    $('sidebar').classList.remove('open');
    $('sidebar-overlay').hidden = true;
    $('menu-toggle').setAttribute('aria-expanded', 'false');
    syncBodyLock();
    syncBottomNav();
  }

  // === ИНФО-МОДАЛКИ И ДОРОЖНАЯ КАРТА ===
  const INFO_MODALS = {
    privacy: {
      title: 'Конфиденциальность',
      content: 'Черновики, закладки и настройки темы хранятся локально в вашем браузере.\n\nПосле нажатия «Отправить на проверку» текст истории и приложенные файлы отправляются на сервер проекта (Supabase) для модерации. Не указывайте пароли, токены, персональные данные коллег или клиентов и коммерческую тайну.\n\nПереключатель «Скрыть имя и компанию в этой истории» убирает ваш профиль из публичной карточки, но не заменяет самостоятельную проверку текста перед отправкой.',
    },
    terms: {
      title: 'Условия публикации',
      content: 'Публикуйте собственный опыт с честным разбором: контекст, решение, итог и извлечённый урок.\n\nЗапрещены оскорбления, клевета, чужие персональные данные, рабочие секреты, спам и вымысел. Истории проходят ручную модерацию до появления в музее.\n\nГрабли — внутренняя игровая валюта благодарности, они не являются денежными средствами и не обмениваются на рубли.',
    },
  };

  function openInfoModal(key, trigger) {
    const data = INFO_MODALS[key];
    if (!data) return;
    closeSidebar();
    detailMode = null;
    activeDetailId = null;
    $('detail-modal-box').classList.add('is-info');
    $('modal-title').classList.remove('sr-only');
    $('modal-title').textContent = data.title;
    $('detail-head-caption').textContent = '';
    $('modal-open-full').hidden = true;
    $('modal-content').innerHTML = `<p class="info-modal-text">${escapeHtml(data.content)}</p>`;
    openDialog('modal-overlay', trigger);
  }

  function renderRoadmapVotes() {
    const votes = storage.get(KEYS.roadmap, {}) || {};
    document.querySelectorAll('[data-roadmap-vote]').forEach((btn) => {
      const key = btn.dataset.roadmapVote;
      const count = Number(storage.get(`${KEYS.roadmap}:${key}`, 0)) || 0;
      const voted = Boolean(votes[`${userKey()}:${key}`]);
      btn.querySelector('span').textContent = count;
      btn.disabled = voted;
      btn.classList.toggle('voted', voted);
    });
  }

  async function voteRoadmap(key) {
    if (!currentUser) { openAuth(); return; }
    const votes = storage.get(KEYS.roadmap, {}) || {};
    const voteKey = `${userKey()}:${key}`;
    if (votes[voteKey]) return;
    if ((Number(currentUser.balance) || 0) < 5) { showToast('Для голоса нужно 5 Граблей.', 'error'); return; }
    const ok = await askConfirm({
      title: 'Поддержать идею за 5 Граблей?',
      text: 'Голос помогает выбрать следующую функцию КРАШТЕСТА. С баланса спишется 5 Граблей.',
      confirmText: 'Проголосовать · −5 🌾',
    });
    if (!ok) return;
    votes[voteKey] = true;
    storage.set(KEYS.roadmap, votes);
    storage.set(`${KEYS.roadmap}:${key}`, (Number(storage.get(`${KEYS.roadmap}:${key}`, 0)) || 0) + 1);
    await updateBalance(-5);
    renderRoadmapVotes();
    showToast('Голос учтён! Спасибо −5 🌾');
  }

  // === ФОНОВЫЙ CANVAS ===
  function initCanvas() {
    const canvas = $('bg-canvas');
    if (!canvas || !canvas.getContext) return;
    let ctx = null;
    try { ctx = canvas.getContext('2d'); } catch { return; }
    if (!ctx) return;
    const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    if (reduceMotion) return;
    let raf = null;
    let particles = [];
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      particles = Array.from({ length: Math.min(48, Math.floor(window.innerWidth / 24)) }, () => ({
        x: Math.random() * canvas.width, y: Math.random() * canvas.height,
        r: Math.random() * 1.8 + 0.5, dx: (Math.random() - 0.5) * 0.25, dy: (Math.random() - 0.5) * 0.25,
      }));
    };
    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = document.documentElement.getAttribute('data-theme') === 'light' ? 'rgba(229,53,69,0.18)' : 'rgba(255,71,87,0.28)';
      for (const p of particles) {
        p.x += p.dx; p.y += p.dy;
        if (p.x < 0 || p.x > canvas.width) p.dx *= -1;
        if (p.y < 0 || p.y > canvas.height) p.dy *= -1;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      raf = window.requestAnimationFrame(tick);
    };
    resize();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && raf) { cancelAnimationFrame(raf); raf = null; }
      else if (!document.hidden && !raf) raf = requestAnimationFrame(tick);
    });
    raf = requestAnimationFrame(tick);
  }

  // === ОБРАБОТЧИКИ СОБЫТИЙ ===
  function closeFloatingMenus(except) {
    document.querySelectorAll('[data-more-menu]').forEach((menu) => {
      if (menu.closest('.more-menu-wrap')?.contains(except)) return;
      menu.hidden = true;
      menu.parentElement.querySelector('[data-action="toggle-more"]')?.setAttribute('aria-expanded', 'false');
    });
    document.querySelectorAll('[data-tooltip].is-open').forEach((tip) => {
      if (tip !== except) tip.classList.remove('is-open');
    });
  }

  function onCardActivate(target) {
    const card = target.closest('[data-card-id]');
    if (!card) return false;
    const f = findFailure(card.dataset.cardId);
    if (f) {
      if (f.status === 'pending' && isOwner(f)) openDetailModal(f, card);
      else openDetailModal(f, card);
    }
    return true;
  }

  async function handleGlobalClick(e) {
    const target = e.target;
    if (!(target instanceof Element)) return;

    // Тултипы на тач-экранах
    const tip = target.closest('[data-tooltip]');
    if (tip && (tip.classList.contains('hint-tip') || tip.classList.contains('term'))) {
      if (tip.tagName === 'BUTTON') e.preventDefault();
      e.stopPropagation();
      const willOpen = !tip.classList.contains('is-open');
      closeFloatingMenus(tip);
      tip.classList.toggle('is-open', willOpen);
      return;
    }

    const moreToggle = target.closest('[data-action="toggle-more"]');
    if (moreToggle) {
      e.stopPropagation();
      const menu = moreToggle.parentElement.querySelector('[data-more-menu]');
      const willOpen = menu.hidden;
      closeFloatingMenus(moreToggle);
      menu.hidden = !willOpen;
      moreToggle.setAttribute('aria-expanded', String(willOpen));
      return;
    }
    if (!target.closest('[data-more-menu]')) closeFloatingMenus();

    const openSubmit = target.closest('[data-open-submit]');
    if (openSubmit) { e.preventDefault(); openSubmitDialog({ trigger: openSubmit }); return; }

    const sectionLink = target.closest('[data-section-link]');
    if (sectionLink) { e.preventDefault(); closeSidebar(); switchSection(sectionLink.dataset.sectionLink); return; }

    const sidebarSection = target.closest('.sidebar-link[data-section]');
    if (sidebarSection) {
      e.preventDefault();
      const sec = sidebarSection.dataset.section;
      closeSidebar();
      if (sec === 'failures') switchSection('failures', { view: 'all' });
      else switchSection(sec);
      return;
    }

    const homeRoute = target.closest('[data-route="home"]');
    if (homeRoute) { e.preventDefault(); closeSidebar(); switchSection('home'); return; }

    const modalLink = target.closest('[data-modal]');
    if (modalLink) { e.preventDefault(); openInfoModal(modalLink.dataset.modal, modalLink); return; }

    const gotoStep = target.closest('[data-goto-step]');
    if (gotoStep) {
      const step = Number(gotoStep.dataset.gotoStep);
      if (step === 2 && !validateStep(1, { showErrors: true })) return;
      setFormStep(step, { focus: true });
      return;
    }

    const shareBtn = target.closest('[data-share-action]');
    if (shareBtn) { shareAction(shareBtn.dataset.shareAction); return; }

    const roadmapBtn = target.closest('[data-roadmap-vote]');
    if (roadmapBtn) { voteRoadmap(roadmapBtn.dataset.roadmapVote); return; }

    const actionEl = target.closest('[data-action]');
    if (actionEl) {
      const action = actionEl.dataset.action;
      const id = actionEl.dataset.id;
      if (action === 'open-detail') { const f = findFailure(id); if (f) openDetailModal(f, actionEl); return; }
      if (action === 'open-full') { openFailurePage(id, { push: true, trigger: actionEl }); return; }
      if (action === 'like') { likeFailure(id); return; }
      if (action === 'bookmark') { toggleBookmark(id); return; }
      if (action === 'share') { openShare(id, actionEl); return; }
      if (action === 'copy-story-link') {
        closeFloatingMenus();
        const ok = await copyText(shareLink(id));
        showToast(ok ? 'Прямая ссылка скопирована' : 'Не удалось скопировать ссылку', ok ? 'success' : 'error');
        return;
      }
      if (action === 'filter-tag') { setFilterTag(actionEl.dataset.tag); return; }
      if (action === 'open-profile') { openProfile(actionEl.dataset.login); return; }
      if (action === 'open-friends') { switchSection('friends'); return; }
      if (action === 'open-friend-requests') { switchFriendsSubView('requests'); return; }
      if (action === 'back-to-friends') { switchFriendsSubView('main'); return; }
      if (action === 'edit-avatar') { if (!actionEl.disabled) openAvatarDialog(actionEl); return; }
      if (action === 'photo') { e.stopPropagation(); openLightbox(id, Number(actionEl.dataset.index)); return; }
      if (action === 'remove-photo') {
        photos.splice(Number(actionEl.dataset.index), 1);
        formTouched = true;
        renderPhotoPreviews(); renderFormPreview(); scheduleDraftSave();
        return;
      }
      if (action === 'report') { closeFloatingMenus(); openReport(id, actionEl); return; }
      if (action === 'edit-failure') {
        closeFloatingMenus();
        const f = findFailure(id);
        if (f) openSubmitDialog({ editFailure: f, trigger: actionEl });
        return;
      }
      if (action === 'delete-failure') { closeFloatingMenus(); deleteFailure(id); return; }
      if (action === 'reveal-author') { revealAuthor(id); return; }
      if (action === 'tip-preset') {
        selectedTipAmount = Number(actionEl.dataset.amount);
        const wrap = actionEl.closest('.support-card');
        wrap.querySelectorAll('.tip-preset').forEach((b) => {
          const on = b === actionEl;
          b.classList.toggle('is-selected', on);
          b.setAttribute('aria-pressed', String(on));
        });
        const input = wrap.querySelector('[data-tip-custom]');
        if (input) input.value = selectedTipAmount;
        return;
      }
      if (action === 'tip-send') { requestDonation(id, actionEl); return; }
      if (action === 'reply-comment') {
        const rootId = actionEl.dataset.rootId || actionEl.dataset.commentId;
        replyTarget = { id: rootId, author: actionEl.dataset.author || 'участнику' };
        refreshOpenDetail();
        detailContainer()?.querySelector('[data-comment-input]')?.focus({ preventScroll: true });
        return;
      }
      if (action === 'cancel-reply') { replyTarget = null; refreshOpenDetail(); return; }
      if (action === 'like-comment') { toggleCommentLike(actionEl.dataset.commentId); return; }
      if (action === 'add-friend') { sendFriendRequest(actionEl.dataset.login); return; }
      if (action === 'accept-friend') { respondFriendRequest(actionEl.dataset.requestId, true, actionEl.dataset.login); return; }
      if (action === 'decline-friend') { respondFriendRequest(actionEl.dataset.requestId, false, actionEl.dataset.login); return; }
      if (action === 'withdraw-friend') { withdrawFriendRequest(actionEl.dataset.requestId, actionEl.dataset.login); return; }
      if (action === 'offer-job') { openJobOffer(actionEl.dataset.login, actionEl.dataset.failureId, actionEl); return; }
      if (action === 'copy-profile-link') { copyProfileLinkAction(); return; }
      if (action === 'open-auth') { openAuth(actionEl); return; }
      if (action === 'show-all-failures') { switchSection('failures', { view: 'all' }); return; }
    }

    if (onCardActivate(target)) return;

    if (target.classList.contains('modal-overlay')) {
      if (target.id === 'confirm-overlay') settleConfirm(false);
      else if (target.id === 'submit-overlay') closeSubmitDialog();
      else if (target.id === 'modal-overlay') { $('modal-title').classList.add('sr-only'); closeDialog('modal-overlay'); }
      else closeDialog(target.id);
    }
  }

  function bindEvents() {
    document.addEventListener('click', handleGlobalClick);

    document.addEventListener('keydown', (e) => {
      if (disposed) return;
      if (!$('photo-lightbox').hidden) {
        if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); return; }
        if (e.key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); return; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); return; }
      }
      const top = topDialog();
      const typingTarget = e.target instanceof Element && e.target.matches('input, textarea, select, [contenteditable="true"]');
      if (!top && !typingTarget && (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'))) {
        e.preventDefault();
        if (currentSection !== 'failures') switchSection('failures', { view: currentView === 'mine' ? 'all' : currentView });
        const search = $('museum-search');
        search.focus({ preventScroll: true });
        search.select?.();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !top) {
        e.preventDefault();
        if (currentSection !== 'failures') switchSection('failures', { view: 'all' });
        $('museum-search').focus({ preventScroll: true });
        $('museum-search').select?.();
        return;
      }
      if (e.key === 'Escape' && !top && e.target === $('museum-search')) {
        if ($('museum-search').value || searchQuery || activeTag || currentFilter !== 'all') resetFilters();
        $('museum-search').blur();
        return;
      }
      if (e.key === 'Tab' && top && !(top.id === 'modal-overlay' && isSplitDetail())) {
        const items = focusableIn(top);
        if (items.length) {
          const first = items[0];
          const last = items[items.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }
      if (e.key === 'Escape') {
        if (top) {
          e.preventDefault();
          if (top.id === 'confirm-overlay') settleConfirm(false);
          else if (top.id === 'submit-overlay') closeSubmitDialog();
          else if (top.id === 'modal-overlay') { $('modal-title').classList.add('sr-only'); closeDialog('modal-overlay'); }
          else closeDialog(top.id);
        } else {
          closeFloatingMenus();
          closeSidebar();
        }
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof Element && e.target.matches('.failure-card[data-card-id]')) {
        e.preventDefault();
        onCardActivate(e.target);
      }
    });

    document.addEventListener('submit', (e) => {
      if (e.target.matches('[data-comment-form]')) { e.preventDefault(); submitComment(e.target); }
      else if (e.target.id === 'job-offer-form') { e.preventDefault(); submitJobOffer(e.target); }
    });

    document.addEventListener('input', (e) => {
      if (disposed) return;
      if (e.target.matches?.('[data-comment-input]')) {
        autoGrowTextarea(e.target);
        updateComposerState(e.target);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (disposed || !e.target.matches?.('[data-comment-input]')) return;
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      const sendWithEnter = e.ctrlKey || e.metaKey || Boolean(window.matchMedia?.('(pointer: fine)')?.matches);
      if (!sendWithEnter) return;
      e.preventDefault();
      const form = e.target.closest('[data-comment-form]');
      if (form && e.target.value.trim().length >= 1 && form.dataset.sending !== '1') {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
    });

    document.addEventListener('change', (e) => {
      if (e.target.matches('[data-comment-anon]')) updateCommentIdentityPreview(e.target.closest('.comment-form'));
      if (e.target.matches('[data-tip-custom]')) {
        const n = Number(e.target.value);
        selectedTipAmount = n > 0 ? n : 0;
        e.target.closest('.support-card')?.querySelectorAll('.tip-preset').forEach((b) => {
          const on = Number(b.dataset.amount) === selectedTipAmount;
          b.classList.toggle('is-selected', on);
          b.setAttribute('aria-pressed', String(on));
        });
      }
    });

    // View tabs / фильтры / поиск / сортировка
    document.querySelectorAll('.view-tab').forEach((btn) => btn.addEventListener('click', () => {
      currentView = btn.dataset.view;
      visibleCount = PAGE_SIZE;
      syncViewTabs();
      showSection('failures');
      renderCards();
    }));
    document.querySelectorAll('.filter-btn').forEach((btn) => btn.addEventListener('click', () => {
      currentFilter = btn.dataset.filter;
      visibleCount = PAGE_SIZE;
      document.querySelectorAll('.filter-btn').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      renderCards();
    }));
    $('museum-search').addEventListener('input', (e) => {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => { if (disposed) return; searchQuery = e.target.value; visibleCount = PAGE_SIZE; renderCards(); }, 180);
    });
    $('museum-sort').addEventListener('change', (e) => { sortMode = e.target.value; visibleCount = PAGE_SIZE; renderCards(); });
    $('load-more').addEventListener('click', () => { visibleCount += PAGE_SIZE; renderCards(); });
    $('reset-filters').addEventListener('click', resetFilters);
    $('empty-reset-filters').addEventListener('click', resetFilters);
    $('fail-page-back').addEventListener('click', () => {
      if (window.history.state?.krashtest) window.history.back();
      else switchSection('failures');
    });

    // Форма провала
    $('submit-form').addEventListener('submit', submitFailure);
    $('submit-form').addEventListener('input', (e) => {
      formTouched = true;
      const el = e.target;
      if (el.id.startsWith('failure-')) {
        const name = el.id.replace('failure-', '');
        if (el.matches('input, textarea, select')) validateField(name, { showError: touchedFields.has(name) });
      }
      updateCounters();
      if (el.id === 'failure-tags') renderFormTagChips();
      if (currentFormStep === 2) renderFormPreview();
      scheduleDraftSave();
    });
    $('submit-form').addEventListener('change', (e) => {
      if (e.target.id === 'failure-category') validateField('category', { showError: $('submit-form').dataset.attempted === '1' });
      formTouched = true;
      if (currentFormStep === 2) renderFormPreview();
      scheduleDraftSave();
    });
    $('submit-form').addEventListener('focusout', (e) => {
      if (e.target.id?.startsWith('failure-')) {
        const name = e.target.id.replace('failure-', '');
        if (FIELD_MIN[name] || name === 'category') {
          const attempted = $('submit-form').dataset.attempted === '1';
          if (attempted) touchedFields.add(name);
          validateField(name, { showError: touchedFields.has(name) });
        }
      }
    });
    $('form-next-btn').addEventListener('click', () => {
      $('submit-form').dataset.attempted = '1';
      if (validateStep(1, { showErrors: true })) {
        delete $('submit-form').dataset.attempted;
        setFormStep(2, { focus: true });
        scheduleDraftSave();
      }
    });
    $('form-back-btn').addEventListener('click', () => setFormStep(1, { focus: true }));
    $('save-draft-btn').addEventListener('click', () => saveDraft({ silent: false }));
    $('draft-clear').addEventListener('click', async () => {
      const ok = await askConfirm({ title: 'Удалить черновик?', text: 'Текст несохранённой истории будет очищен.', confirmText: 'Удалить черновик', danger: true });
      if (ok) { clearDraft({ resetForm: true }); setFormStep(1); $('draft-status').textContent = 'Черновик удалён'; showToast('Черновик удалён'); }
    });
    $('failure-photos').addEventListener('change', handlePhotoSelection);
    $('submit-close').addEventListener('click', closeSubmitDialog);

    // Модалки
    $('modal-close').addEventListener('click', () => { $('modal-title').classList.add('sr-only'); closeDialog('modal-overlay'); });
    $('modal-back-btn').addEventListener('click', () => { $('modal-title').classList.add('sr-only'); closeDialog('modal-overlay'); });
    $('modal-open-full').addEventListener('click', (e) => openFailurePage(e.currentTarget.dataset.id, { push: true }));
    $('fail-page-share').addEventListener('click', (e) => { if (activeDetailId) openShare(activeDetailId, e.currentTarget); });

    // Нижняя навигация и плавающая кнопка «＋» (только главная и музей)
    $('bottom-nav').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bottom-nav]');
      if (!btn) return;
      const key = btn.dataset.bottomNav;
      haptic(4);
      if (key === 'menu') {
        if ($('sidebar').classList.contains('open')) closeSidebar(); else openSidebar();
        return;
      }
      closeSidebar();
      const alreadyThere = (key === 'home' && currentSection === 'home')
        || (key === 'failures' && currentSection === 'failures' && currentView === 'all')
        || (key === 'saved' && currentSection === 'failures' && currentView === 'saved')
        || (key === 'profile' && currentSection === 'profile' && !activeProfileLogin);
      if (alreadyThere) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (key === 'home') switchSection('home');
      else if (key === 'failures') switchSection('failures', { view: 'all' });
      else if (key === 'saved') switchSection('saved');
      else if (key === 'profile') openProfile(null);
    });
    $('mobile-fab').addEventListener('click', (e) => {
      haptic(8);
      openSubmitDialog({ trigger: e.currentTarget });
    });

    // Свайп вниз за шапку bottom-sheet на телефоне
    let sheetDrag = null;
    document.addEventListener('pointerdown', (e) => {
      if (disposed || window.innerWidth > 640 || e.button !== 0) return;
      const head = e.target.closest?.('.modal-sticky-head');
      if (!head || e.target.closest('button, a, input, textarea, select, label')) return;
      const overlay = head.closest('.modal-overlay');
      if (!overlay || ['modal-overlay', 'confirm-overlay'].includes(overlay.id)) return;
      const sheet = head.closest('.modal');
      if (!sheet || sheet.scrollTop > 4) return;
      sheetDrag = { overlay, sheet, startY: e.clientY, dy: 0 };
    });
    document.addEventListener('pointermove', (e) => {
      if (disposed || !sheetDrag) return;
      const dy = Math.max(0, e.clientY - sheetDrag.startY);
      sheetDrag.dy = dy;
      if (dy > 6) {
        sheetDrag.sheet.classList.add('is-dragging');
        sheetDrag.sheet.style.transform = `translateY(${Math.min(dy, 260)}px)`;
      }
    });
    const finishSheetDrag = () => {
      if (disposed || !sheetDrag) return;
      const { overlay, sheet, dy } = sheetDrag;
      sheetDrag = null;
      sheet.classList.remove('is-dragging');
      sheet.style.transform = '';
      if (dy <= 90) return;
      haptic(8);
      if (overlay.id === 'submit-overlay') closeSubmitDialog();
      else if (overlay.id === 'auth-overlay') { resumeAfterAuth = false; closeDialog('auth-overlay'); }
      else closeDialog(overlay.id);
    };
    document.addEventListener('pointerup', finishSheetDrag);
    document.addEventListener('pointercancel', finishSheetDrag);
    window.addEventListener('resize', () => {
      if (disposed) return;
      syncBodyLock();
      syncBottomNav();
    });
    $('share-close').addEventListener('click', () => closeDialog('share-overlay'));
    $('share-copy-btn').addEventListener('click', async () => {
      const ok = await copyText($('share-url-input').value);
      if (ok) {
        $('share-copy-btn').textContent = 'Скопировано ✓';
        setTimeout(() => { $('share-copy-btn').textContent = 'Копировать'; }, 1800);
      } else {
        $('share-url-input').focus(); $('share-url-input').select();
        showToast('Выделите и скопируйте ссылку вручную (Ctrl/Cmd+C)', 'error');
      }
    });
    $('confirm-cancel').addEventListener('click', () => settleConfirm(false));
    $('confirm-accept').addEventListener('click', () => settleConfirm(true));
    $('report-close').addEventListener('click', () => closeDialog('report-overlay'));
    $('report-form').addEventListener('submit', submitReport);
    $('job-close').addEventListener('click', () => closeDialog('job-overlay'));

    // Лайтбокс
    $('lightbox-close').addEventListener('click', closeLightbox);
    $('lightbox-prev').addEventListener('click', () => stepLightbox(-1));
    $('lightbox-next').addEventListener('click', () => stepLightbox(1));
    $('photo-lightbox').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeLightbox(); });

    // Авторизация
    $('auth-btn').addEventListener('click', (e) => openAuth(e.currentTarget));
    $('profile-login-btn').addEventListener('click', (e) => openAuth(e.currentTarget));
    $('friends-login-btn').addEventListener('click', (e) => openAuth(e.currentTarget));
    $('lightbox-open-story').addEventListener('click', () => {
      const failureId = lightboxState.failureId;
      if (!failureId) return;
      closeLightbox();
      openFailurePage(failureId, { push: true });
    });
    $('auth-close').addEventListener('click', () => { resumeAfterAuth = false; closeDialog('auth-overlay'); });
    $('auth-form').addEventListener('submit', (e) => { e.preventDefault(); doAuth(false); });
    $('auth-register').addEventListener('click', () => doAuth(true));
    $('logout-btn')?.addEventListener('click', logout);
    $('sidebar-logout').addEventListener('click', logout);
    $('profile-logout').addEventListener('click', logout);
    $('nav-profile-btn').addEventListener('click', () => openProfile(null));

    // Аватар профиля (кнопки «Изменить аватар» и #profile-avatar работают через делегированный data-action="edit-avatar")
    $('avatar-close').addEventListener('click', () => closeDialog('avatar-overlay'));
    $('avatar-upload-btn').addEventListener('click', () => $('avatar-file-input').click());
    $('avatar-file-input').addEventListener('change', (e) => handleAvatarFile(e.target.files?.[0]));
    $('avatar-remove-btn').addEventListener('click', () => commitAvatar({ url: '', emoji: '' }));
    $('avatar-emoji-grid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-emoji]');
      if (!btn || btn.disabled) return;
      const emoji = btn.dataset.emoji;
      commitAvatar({ url: '', emoji });
    });
    const dropzone = $('avatar-dropzone');
    ['dragenter', 'dragover'].forEach((type) => dropzone.addEventListener(type, (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    }));
    ['dragleave', 'drop'].forEach((type) => dropzone.addEventListener(type, (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
    }));
    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file && !$('avatar-upload-btn').disabled) handleAvatarFile(file);
    });

    // Профиль
    $('profile-copy-login').addEventListener('click', copyLoginAction);
    $('profile-copy-link').addEventListener('click', copyProfileLinkAction);
    $('profile-save').addEventListener('click', saveProfile);
    $('profile-bio').addEventListener('input', (e) => { $('profile-counter').textContent = formatNumber(e.target.value.length); });
    $('friends-send-btn').addEventListener('click', async () => {
      const input = $('friends-login-input');
      const status = $('friends-send-status');
      const ok = await sendFriendRequest(input.value);
      status.classList.toggle('is-error', !ok);
      status.textContent = ok ? 'Заявка отправлена ✓' : '';
      if (ok) input.value = '';
    });
    $('friends-login-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('friends-send-btn').click(); } });

    // Боковое меню
    $('menu-toggle').addEventListener('click', () => $('sidebar').classList.contains('open') ? closeSidebar() : openSidebar());
    $('sidebar-overlay').addEventListener('click', closeSidebar);
    $('sidebar-collapse').addEventListener('click', () => {
      document.body.classList.add('sidebar-hidden');
      try { window.localStorage.setItem(KEYS.sidebar, '1'); } catch { /* ignore */ }
    });
    $('sidebar-restore').addEventListener('click', () => {
      document.body.classList.remove('sidebar-hidden');
      try { window.localStorage.setItem(KEYS.sidebar, '0'); } catch { /* ignore */ }
    });
    window.addEventListener('popstate', routeFromLocation);
    window.addEventListener('hashchange', () => { if (window.location.protocol === 'file:') routeFromLocation(); });
  }

  // === ИНИЦИАЛИЗАЦИЯ ===
  async function init() {
    document.querySelectorAll('[data-current-year]').forEach((el) => { el.textContent = String(new Date().getFullYear()); });
    try {
      if (window.localStorage.getItem(KEYS.sidebar) === '1') document.body.classList.add('sidebar-hidden');
    } catch { /* ignore */ }
    if (!document.documentElement.getAttribute('data-theme')) {
      let theme = 'dark';
      try { theme = window.localStorage.getItem('theme') || 'dark'; } catch { /* dark */ }
      document.documentElement.setAttribute('data-theme', theme);
    }

    stripPlaceholders();
    bindEvents();
    updateAuthUI();
    refreshFormUI();
    setFormStep(1);
    showSection('home');
    renderCards();
    initCanvas();

    await Promise.allSettled([fetchRemote(), fetchStats(), refreshFriendCache()]);
    syncFriendsBadge();
    dataReady = true;
    renderCards();
    if (currentSection === 'profile') loadProfile(activeProfileLogin);
    await routeFromLocation();
  }

  // Небольшой публичный интерфейс чистых функций для тестов и отладки.
  window.Krashtest = {
    parseTags,
    normalizeFailure,
    normalizeAvatarUrl,
    normalizeAvatarEmoji,
    normalizeCategory,
    readingMinutes,
    extractLogin,
    shareLink,
    profileLink,
    getState: () => ({ currentUser, remoteOnline, currentSection, currentView, activeDetailId }),
    destroy: () => {
      disposed = true;
      clearTimeout(draftTimer);
      clearTimeout(copyLoginTimer);
      clearTimeout(searchDebounceTimer);
      for (const timer of toastTimers) clearTimeout(timer);
      toastTimers.clear();
      if (resolveConfirm) { const r = resolveConfirm; resolveConfirm = null; r(false); }
    },
  };

  init();
})();
