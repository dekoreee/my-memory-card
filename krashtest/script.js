// КРАШТЕСТ — script.js

// === НАСТРОЙКИ SUPABASE ===
const SUPABASE_URL = 'https://avetjlmayllbgxeqvmdz.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_1zclLJB4IO0wy5GUmOQClw_pDTkNRUC';
const SUPABASE_HEADERS = {
  'Content-Type': 'application/json',
  'apikey': SUPABASE_ANON_KEY,
};

const STORAGE_KEY = 'anti_portfolio_failures_v1';
const LOCAL_FAILURES_KEY = 'anti_portfolio_local_failures_v1';
const LIKES_KEY = 'anti_portfolio_likes_v1';
const USER_KEY = 'anti_portfolio_user_v1';
const LOCAL_COMMENTS_KEY = 'anti_portfolio_local_comments_v1';
const LOCAL_RATINGS_KEY = 'anti_portfolio_local_ratings_v1';
const CAREER_PROFILE_KEY = 'krashtest_career_profile_v1';
const ROADMAP_VOTES_KEY = 'krashtest_roadmap_votes_v1';

function loadLocalFailures() {
  try { return JSON.parse(localStorage.getItem(LOCAL_FAILURES_KEY) || '[]'); } catch { return []; }
}
function saveLocalFailures(list) { localStorage.setItem(LOCAL_FAILURES_KEY, JSON.stringify(list)); }
function seedLocalFailures() {
  const list = loadLocalFailures();
  if (list.length) return list;
  const demo = [];
  saveLocalFailures(demo);
  return demo;
}
function loadLocalComments() {
  try { return JSON.parse(localStorage.getItem(LOCAL_COMMENTS_KEY) || '[]'); } catch { return []; }
}
function saveLocalComments(list) { localStorage.setItem(LOCAL_COMMENTS_KEY, JSON.stringify(list)); }
function loadLocalRatings() {
  try { return JSON.parse(localStorage.getItem(LOCAL_RATINGS_KEY) || '[]'); } catch { return []; }
}
function saveLocalRatings(list) { localStorage.setItem(LOCAL_RATINGS_KEY, JSON.stringify(list)); }

function loadUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
}
function saveUser(u) { if (u) localStorage.setItem(USER_KEY, JSON.stringify(u)); else localStorage.removeItem(USER_KEY); }
function careerProfileKey(user = currentUser) { return `${CAREER_PROFILE_KEY}:${user?.id || user?.login || 'guest'}`; }
function loadCareerProfile(user = currentUser) {
  try { return JSON.parse(localStorage.getItem(careerProfileKey(user)) || '{}'); } catch { return {}; }
}
function saveCareerProfile(profile, user = currentUser) {
  localStorage.setItem(careerProfileKey(user), JSON.stringify(profile));
}
let currentUser = loadUser();

async function api(path, opts = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: { ...SUPABASE_HEADERS, ...(opts.headers || {}) },
  });
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error(`${res.status}: ${text}`);
  return data;
}

function isOwner(f) { return currentUser && f.user_id && String(f.user_id) === String(currentUser.id); }
function authorName(f) { return (f.anonymous && !isOwner(f)) ? 'Анонимно' : (f.author || 'Участник'); }

async function updateBalance(delta) {
  if (!currentUser) return;
  currentUser.balance = Math.max(0, (currentUser.balance || 0) + delta);
  saveUser(currentUser);
  updateBalanceUI();
  try {
    await api(`users?id=eq.${currentUser.id}`, { method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ balance: currentUser.balance }) });
  } catch (err) { showToast(`Не удалось сохранить баланс: ${err.message}`, 'error'); }
}
function updateBalanceUI() {
  const badge = document.getElementById('balance-badge');
  if (currentUser) {
    badge.hidden = false;
    document.getElementById('balance-value').textContent = currentUser.balance || 0;
    document.getElementById('auth-btn').hidden = true;
    document.getElementById('logout-btn').hidden = false;
    if (typeof renderRoadmapVotes === 'function') renderRoadmapVotes();
  } else {
    badge.hidden = true;
    document.getElementById('auth-btn').hidden = false;
    document.getElementById('logout-btn').hidden = true;
    if (typeof renderRoadmapVotes === 'function') renderRoadmapVotes();
  }
}
const CATEGORY_MAP = {
  production: '🚀 Продакшн',
  startup: '💡 Стартап',
  career: '💼 Карьера',
  techdebt: '🛠 Техдолг',
  rejections: '📮 Отказы',
  other: '📦 Другое',
};

function loadLocal() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; }
}
function saveLocal(list) { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); }
function loadLikes() {
  try { return JSON.parse(localStorage.getItem(LIKES_KEY) || '[]'); } catch { return []; }
}
function saveLikes(list) { localStorage.setItem(LIKES_KEY, JSON.stringify(list)); }

let remoteFailures = [];
let localFailures = seedLocalFailures();
let currentView = 'all';
let currentFilter = 'all';
let searchQuery = '';
let sortMode = 'newest';
let visibleCount = 10;
let activeFailure = null;
let photos = [];

const MAX_PHOTOS = 5;
const MAX_GIF_BYTES = 2 * 1024 * 1024;

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 600;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.65));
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
  let files = Array.from(e.target.files || []);
  if (files.length > MAX_PHOTOS) {
    files = files.slice(0, MAX_PHOTOS);
    showToast('Максимум 5 файлов', 'error');
  }
  for (const file of files) {
    const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    if (isGif) {
      if (file.size > MAX_GIF_BYTES) {
        showToast(`GIF «${file.name}» больше 2 МБ`, 'error');
        continue;
      }
      photos.push(await readFileAsDataURL(file));
    } else {
      try {
        photos.push(await compressImage(file));
      } catch {
        showToast(`Не удалось обработать «${file.name}»`, 'error');
      }
    }
  }
  e.target.value = '';
  renderPhotoPreviews();
}

function renderPhotoPreviews() {
  const box = document.getElementById('photo-previews');
  if (!box) return;
  box.innerHTML = photos.map((src, i) => `
    <div class="photo-preview">
      <img src="${escapeHtml(src)}" alt="Прикреплённое фото ${i + 1}">
      <button type="button" class="photo-preview-remove" data-photo-index="${i}" aria-label="Удалить фото">&times;</button>
    </div>`).join('');
}

function clearPhotos() {
  photos = [];
  renderPhotoPreviews();
}

document.getElementById('failure-photos').addEventListener('change', handlePhotoSelection);
document.getElementById('photo-previews').addEventListener('click', e => {
  const btn = e.target.closest('[data-photo-index]');
  if (!btn) return;
  photos.splice(Number(btn.dataset.photoIndex), 1);
  renderPhotoPreviews();
});

function allFailures() {
  if (remoteFailures.length) {
    const remoteIds = new Set(remoteFailures.map(f => String(f.id)));
    const localOnly = localFailures.filter(f => !remoteIds.has(String(f.id)) && String(f.id).indexOf('local_demo_') !== 0);
    return currentView === 'mine' ? [...remoteFailures, ...localOnly].filter(f => isOwner(f)) : [...remoteFailures, ...localOnly];
  }
  const localOnly = localFailures.filter(f => currentView !== 'mine' || isOwner(f));
  return currentView === 'mine' ? localOnly.filter(f => isOwner(f)) : localOnly;
}

async function fetchRemote() {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/failures?select=*,user_login&status=eq.approved&order=created_at.desc`, {
      headers: SUPABASE_HEADERS,
    });
    const text = await res.text();
    if (!res.ok) {
      showToast(`Ошибка загрузки (${res.status}): ${text}`, 'error');
      return;
    }
    remoteFailures = JSON.parse(text);
    localStorage.removeItem(LOCAL_FAILURES_KEY);
    localFailures = [];
  } catch (err) {
    showToast(`Сеть недоступна, локальный режим: ${err.message}`, 'error');
  }
}

function renderCards() {
  const grid = document.getElementById('failures-grid');
  const empty = document.getElementById('empty-state');
  const emptySearch = document.getElementById('empty-search');
  const loadMore = document.getElementById('load-more');
  const source = allFailures();
  let filtered = currentFilter === 'all' ? source : source.filter(f => f.category === currentFilter);
  const q = searchQuery.trim().toLowerCase();
  if (q) {
    filtered = filtered.filter(f =>
      [f.title, f.story, f.lesson, f.decision].some(v =>
        String(v || '').toLowerCase().includes(q)
      )
    );
  }
  filtered = [...filtered].sort((a, b) => {
    if (sortMode === 'rating') return (b.rating_avg || 0) - (a.rating_avg || 0);
    if (sortMode === 'likes') return (b.likes || 0) - (a.likes || 0);
    return new Date(b.created_at || 0) - new Date(a.created_at || 0);
  });
  renderExhibitDay(source);
  renderTopFailures(source);
  const toShow = filtered.slice(0, visibleCount);
  const likes = loadLikes();

  if (filtered.length === 0) {
    grid.innerHTML = '';
    loadMore.style.display = 'none';
    if (q) {
      empty.hidden = true;
      emptySearch.hidden = false;
    } else {
      empty.hidden = false;
      emptySearch.hidden = true;
    }
  } else {
    empty.hidden = true;
    emptySearch.hidden = true;
    grid.innerHTML = toShow.map(f => `
      <article class="failure-card" role="listitem" data-id="${escapeHtml(f.id)}">
        <div class="failure-card-header">
          <span class="failure-card-tag">${CATEGORY_MAP[f.category] || '📦 Другое'}</span>
          <span class="failure-card-date">${f.date || (f.created_at ? new Date(f.created_at).toLocaleDateString('ru-RU') : '')}</span>
        </div>
        ${hasCost(f) ? `<div class="failure-card-cost">💰 ${escapeHtml(f.cost)}</div>` : ''}
        <h3 class="failure-card-title">${escapeHtml(f.title)}</h3>
        <p class="failure-card-desc">${escapeHtml(f.story || f.context || '')}</p>
        ${Array.isArray(f.photos) && f.photos.length ? `<div class="card-photos">${f.photos.map((src, i) => `<img class="card-photo" src="${escapeHtml(src)}" alt="Фото ${i + 1}" loading="lazy" data-photo-full="${escapeHtml(src)}">`).join('')}</div>` : ''}
        <div class="failure-card-footer">
          <span class="failure-card-author" data-author="${escapeHtml(authorName(f))}"${f.user_login ? ` data-login="${escapeHtml(f.user_login)}"` : ''}>${escapeHtml(authorName(f))}</span>
          <span class="failure-card-likes">🤍 ${f.likes || 0}${likes.includes(f.id) ? ' ✓' : ''}</span>
        </div>
        ${f.rating_avg ? `<div class="card-rating">⭐ ${Number(f.rating_avg).toFixed(1)} (${f.rating_count || 0})</div>` : ''}
        ${isOwner(f) ? `<div class="owner-actions"><button class="btn btn-outline" data-owner-edit="${f.id}">Раскрыть / Редактировать</button></div>` : ''}
        <div class="share-buttons">
          <button class="btn btn-outline" data-share="open" data-id="${f.id}">Поделиться</button>
        </div>
      </article>
    `).join('');
    loadMore.style.display = toShow.length < filtered.length ? '' : 'none';
  }
  updateStats(source);
}

function hasCost(f) {
  const c = f.cost;
  return c !== undefined && c !== null && String(c).trim() !== '' && String(c).trim() !== '0';
}
function numericLoss(f) {
  if (Number.isFinite(Number(f?.money_loss))) return Number(f.money_loss);
  const raw = String(f?.cost || '').trim();
  if (!raw) return 0;
  const hasCurrency = /₽|руб\.?|RUB|\$/i.test(raw);
  const isBareNumber = /^\d[\d\s.,]*$/.test(raw);
  if (!hasCurrency && !isBareNumber) return 0;
  const match = raw.match(/[\d\s.,]+/);
  if (!match) return 0;
  const value = Number(match[0].replace(/[\s.]/g, '').replace(',', '.'));
  return Number.isFinite(value) ? value : 0;
}

function escapeHtml(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

let statsCache = null;
async function fetchStats() {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/public_stats?select=*`, { headers: SUPABASE_HEADERS });
    if (res.ok) {
      const data = await res.json();
      statsCache = Array.isArray(data) ? data[0] || null : data;
    }
  } catch { /* ignore */ }
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/public_cost_stats?select=*`, { headers: SUPABASE_HEADERS });
    if (res.ok) {
      const data = await res.json();
      const row = Array.isArray(data) ? data[0] || {} : data || {};
      if (!statsCache) statsCache = {};
      statsCache.cost = row.total_cost;
    }
  } catch { /* ignore */ }
  updateStats();
}

function updateStats(source = allFailures()) {
  const s = statsCache || {};
  const totalEl = document.getElementById('stat-total');
  const authorsEl = document.getElementById('stat-authors');
  const costEl = document.getElementById('stat-cost');
  if (totalEl) totalEl.textContent = s.total_failures ?? s.total ?? source.length;
  if (authorsEl) authorsEl.textContent = s.total_authors ?? s.authors ?? new Set(source.map(f => f.author || 'user')).size;
  if (costEl) {
    const raw = s.cost;
    const num = (raw === undefined || raw === null || String(raw).trim() === '')
      ? source.reduce((sum, f) => sum + numericLoss(f), 0)
      : Number(raw);
    costEl.textContent = `${Number.isFinite(num) ? num.toLocaleString('ru-RU') : 0} ₽`;
  }
}

function renderTopFailures(source) {
  const grid = document.getElementById('weekly-grid');
  const empty = document.getElementById('weekly-empty');
  if (!grid || !empty) return;
  const top = [...source].sort((a, b) => (Number(b.likes) || 0) - (Number(a.likes) || 0) || new Date(b.created_at || 0) - new Date(a.created_at || 0)).slice(0, 3);
  empty.hidden = top.length > 0;
  grid.innerHTML = top.map(f => `
    <article class="failure-card weekly-card" role="button" tabindex="0" data-id="${escapeHtml(f.id)}" aria-label="Открыть историю: ${escapeHtml(f.title)}">
      <div class="failure-card-header"><span class="failure-card-tag">${CATEGORY_MAP[f.category] || '📦 Другое'}</span><span class="failure-card-likes">🤝 ${Number(f.likes) || 0}</span></div>
      ${hasCost(f) ? `<div class="failure-card-cost">💸 ${escapeHtml(f.cost)}</div>` : ''}
      <h3 class="failure-card-title">${escapeHtml(f.title)}</h3>
      <p class="failure-card-desc">${escapeHtml(f.story || f.context || '')}</p>
      <span class="weekly-open">Читать разбор →</span>
    </article>`).join('');
}

function renderExhibitDay(source) {
  const box = document.getElementById('exhibit-day');
  if (!source.length) { box.hidden = true; return; }
  const top = [...source].sort((a, b) => (b.likes || 0) - (a.likes || 0) || new Date(b.created_at || 0) - new Date(a.created_at || 0))[0];
  box.hidden = false;
  box.dataset.id = top.id;
  box.innerHTML = `
    <div class="exhibit-day-badge">🏆 Экспонат дня</div>
    <div class="exhibit-day-title">${escapeHtml(top.title)}</div>
    ${hasCost(top) ? `<div class="exhibit-day-cost">💰 ${escapeHtml(top.cost)}</div>` : ''}
    <p class="exhibit-day-desc">${escapeHtml(top.story || top.context || '')}</p>`;
}

function openAuthorTimeline(author) {
  const list = allFailures().filter(f => (f.author || 'Участник') === author && !f.anonymous)
    .sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
  document.getElementById('modal-title').textContent = `Путь автора: ${author}`;
  document.getElementById('modal-content').innerHTML = list.length
    ? list.map((f, i) => `<div class="detail-row"><h4>${i + 1}. ${escapeHtml(f.title)}</h4><p>${CATEGORY_MAP[f.category] || '📦 Другое'}${f.cost ? ' · 💰 ' + escapeHtml(f.cost) : ''}</p></div>`).join('')
    : '<p>Пока нет других провалов у этого автора.</p>';
  document.getElementById('modal-actions').hidden = true;
  document.getElementById('comments-block').hidden = true;
  document.getElementById('modal-overlay').hidden = false;
  document.body.style.overflow = 'hidden';
}

function downloadCard(f) {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#1a1a24'); g.addColorStop(1, '#0a0a0f');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = '#ff4757'; x.fillRect(0, 0, W, 14);
  x.textAlign = 'center';
  x.fillStyle = '#ff4757'; x.font = '600 34px monospace';
  x.fillText('КРАШТЕСТ · ЧЕСТНАЯ БАЗА ОПЫТА', W / 2, 130);
  x.fillStyle = '#f0f0f5'; x.font = 'bold 60px sans-serif';
  wrapText(x, f.title, W / 2, 300, W - 160, 72);
  if (f.cost) {
    x.fillStyle = '#ff6b81'; x.font = 'bold 52px monospace';
    x.fillText('💰 ' + f.cost, W / 2, 560);
  }
  x.fillStyle = '#9999aa'; x.font = '32px sans-serif';
  wrapText(x, f.story || f.context || '', W / 2, 680, W - 200, 46, 4);
  x.fillStyle = '#2ed573'; x.font = '600 34px sans-serif';
  wrapText(x, 'Урок: ' + (f.lesson || ''), W / 2, 1000, W - 200, 44, 3);
  x.fillStyle = '#9999aa'; x.font = '30px monospace';
  x.fillText('krashtest-ru.netlify.app', W / 2, H - 90);
  const a = document.createElement('a');
  a.download = 'failure-' + f.id + '.png';
  a.href = c.toDataURL('image/png');
  a.click();
  showToast('Карточка скачана!', 'success');
}

function wrapText(x, text, cx, y, maxW, lh, maxLines = 99) {
  const words = String(text).split(/\s+/); let line = ''; let lines = [];
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (x.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  lines.slice(0, maxLines).forEach((l, i) => x.fillText(l, cx, y + i * lh));
}

function shareLink(failureId) {
  return window.location.origin + window.location.pathname + '#' + failureId;
}

function shareTelegram(failureId) {
  const link = shareLink(failureId);
  const f = allFailures().find(x => String(x.id) === String(failureId));
  const text = f ? f.title : 'Провал из базы КРАШТЕСТ';
  window.open('https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(text), '_blank');
}

function shareVK(failureId) {
  const link = shareLink(failureId);
  window.open('https://vk.com/share.php?url=' + encodeURIComponent(link), '_blank');
}

function shareWhatsApp(failureId) {
  const link = shareLink(failureId);
  const f = allFailures().find(x => String(x.id) === String(failureId));
  const text = (f ? f.title + ' ' : '') + link;
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
}

function shareX(failureId) {
  const link = shareLink(failureId);
  const f = allFailures().find(x => String(x.id) === String(failureId));
  const text = f ? f.title : 'Провал из базы КРАШТЕСТ';
  window.open('https://twitter.com/intent/tweet?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(text), '_blank');
}

function isNativeShareAvailable() {
  return (window.location.protocol === 'https:' || window.location.protocol === 'http:')
    && !!navigator.share && !!navigator.canShare;
}

function shareNative(failureId) {
  if (!isNativeShareAvailable()) return;
  const link = shareLink(failureId);
  const f = allFailures().find(x => String(x.id) === String(failureId));
  const data = { title: f ? f.title : 'Провал из базы КРАШТЕСТ', url: link };
  try {
    if (navigator.canShare && navigator.canShare(data)) navigator.share(data).catch(() => {});
  } catch (e) {}
}

let shareOverlay = null;
let shareFailureId = null;

function buildShareOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'share-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;z-index:1000;';
  const box = document.createElement('div');
  box.className = 'modal';
  box.style.cssText = 'background:var(--card-bg,#1a1a24);color:var(--text,#f0f0f5);padding:24px;border-radius:12px;min-width:260px;max-width:90vw;box-shadow:0 8px 32px rgba(0,0,0,.5);';
  box.innerHTML = `
    <h3 class="modal-title" style="margin:0 0 16px;">Поделиться</h3>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <button class="btn btn-outline" data-share-action="telegram">Telegram</button>
      <button class="btn btn-outline" data-share-action="vk">VK</button>
      <button class="btn btn-outline" data-share-action="whatsapp">WhatsApp</button>
      <button class="btn btn-outline" data-share-action="x">X (Twitter)</button>
      <button class="btn btn-outline" data-share-action="copy">Скопировать ссылку</button>
      <button class="btn btn-outline" data-share-action="native" ${isNativeShareAvailable() ? '' : 'style="display:none"'}>Другие приложения</button>
      <button class="btn btn-outline" data-share-action="close">Закрыть</button>
    </div>`;
  overlay.appendChild(box);
  overlay.addEventListener('click', e => {
    if (e.target === overlay) { closeShare(); return; }
    const btn = e.target.closest('[data-share-action]');
    if (!btn) return;
    e.stopPropagation();
    const action = btn.dataset.shareAction;
    if (action === 'close') { closeShare(); return; }
    if (!shareFailureId) return;
    if (action === 'telegram') shareTelegram(shareFailureId);
    else if (action === 'vk') shareVK(shareFailureId);
    else if (action === 'whatsapp') shareWhatsApp(shareFailureId);
    else if (action === 'x') shareX(shareFailureId);
    else if (action === 'copy') copyLink(shareFailureId);
    else if (action === 'native') shareNative(shareFailureId);
  });
  document.body.appendChild(overlay);
  return overlay;
}

function openShare(failureId) {
  shareFailureId = failureId;
  if (!shareOverlay) shareOverlay = buildShareOverlay();
  shareOverlay.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeShare() {
  if (shareOverlay) shareOverlay.hidden = true;
  shareFailureId = null;
  if (document.getElementById('modal-overlay').hidden && document.getElementById('auth-overlay').hidden) document.body.style.overflow = '';
}

function copyLink(failureId) {
  const link = shareLink(failureId);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).then(() => showToast('Ссылка скопирована', 'success'));
  } else {
    alert(link);
  }
}

async function loadComments(id) {
  const list = document.getElementById('comments-list');
  list.innerHTML = '<p class="comment-empty">Загрузка...</p>';
  let remote = [];
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/comments?failure_id=eq.${id}&order=created_at.asc`, { headers: SUPABASE_HEADERS });
    if (!res.ok) {
      const t = await res.text();
      showToast(`Ошибка комментариев (${res.status}): ${t}`, 'error');
      remote = [];
    } else {
      remote = await res.json();
    }
    list.dataset.remote = JSON.stringify(remote);
  } catch {
    list.dataset.remote = '[]';
  }
  const local = loadLocalComments().filter(c => String(c.failure_id) === String(id));
  renderComments([...remote, ...local]);
}

function renderComments(items) {
  const list = document.getElementById('comments-list');
  if (!items.length) { list.innerHTML = '<p class="comment-empty">Комментариев пока нет — будь первым.</p>'; return; }
  list.innerHTML = items.map(c => `
    <div class="comment-item">
      <div class="comment-head">
        <span class="comment-author">${escapeHtml(c.author || 'Анонимно')}</span>
        <span class="comment-time">${c.created_at ? new Date(c.created_at).toLocaleString('ru-RU') : ''}</span>
      </div>
      <div class="comment-text">${escapeHtml(c.text || '')}${c.donation ? ` <span class="comment-donation">🎁 +${c.donation} Граблей</span>` : ''}</div>
    </div>`).join('');
}

// View tabs
document.querySelectorAll('.view-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.view-tab').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');
    currentView = btn.dataset.view;
    visibleCount = 10;
    renderCards();
  });
});

// Filters
document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');
    currentFilter = btn.dataset.filter;
    visibleCount = 10;
    renderCards();
  });
});

document.getElementById('load-more').addEventListener('click', () => { visibleCount += 10; renderCards(); });

let searchTimer = null;
document.getElementById('museum-search').addEventListener('input', e => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { searchQuery = e.target.value; visibleCount = 10; renderCards(); }, 200);
});
document.getElementById('museum-sort').addEventListener('change', e => { sortMode = e.target.value; visibleCount = 10; renderCards(); });

// Card click → detail
document.getElementById('failures-grid').addEventListener('click', e => {
  const editBtn = e.target.closest('[data-owner-edit]');
  if (editBtn) {
    e.stopPropagation();
    const f = allFailures().find(x => String(x.id) === editBtn.dataset.ownerEdit);
    if (f) openDetail(f);
    return;
  }
  const authorEl = e.target.closest('.failure-card-author');
  if (authorEl && !authorEl.dataset.author.includes('Анонимно')) {
    e.stopPropagation();
    if (authorEl.dataset.login) { openProfile(authorEl.dataset.login); return; }
    openAuthorTimeline(authorEl.dataset.author);
    return;
  }
  const shareBtn = e.target.closest('[data-share]');
  if (shareBtn) {
    e.stopPropagation();
    if (shareBtn.dataset.share === 'open') openShare(shareBtn.dataset.id);
    return;
  }
  const card = e.target.closest('.failure-card');
  if (!card) return;
  const id = card.dataset.id;
  const f = allFailures().find(x => String(x.id) === String(id));
  if (f) { location.hash = '#' + id; openDetail(f); }
});

document.getElementById('exhibit-day').addEventListener('click', function () {
  const f = allFailures().find(x => String(x.id) === String(this.dataset.id));
  if (f) { location.hash = '#' + f.id; openDetail(f); }
});

document.addEventListener('click', e => {
  const img = e.target.closest('[data-photo-full]');
  if (!img) return;
  e.stopPropagation();
  const overlay = document.createElement('div');
  overlay.className = 'photo-lightbox';
  overlay.innerHTML = `<img src="${escapeHtml(img.dataset.photoFull)}" alt="Фото в полном размере">`;
  overlay.addEventListener('click', () => overlay.remove());
  document.body.appendChild(overlay);
});

function openDetail(f) {
  activeFailure = f;
  const owner = isOwner(f);
  document.getElementById('modal-title').textContent = f.title;
  document.getElementById('modal-content').innerHTML = `
    ${hasCost(f) ? `<div class="detail-row"><h4>Цена провала</h4><p>💰 ${escapeHtml(f.cost)}</p></div>` : ''}
    <div class="detail-row"><h4>Категория</h4><p>${CATEGORY_MAP[f.category] || '📦 Другое'}</p></div>
    <div class="detail-row"><h4>История</h4><p>${escapeHtml(f.story || f.context || '')}</p></div>
    ${Array.isArray(f.photos) && f.photos.length ? `<div class="detail-photos">${f.photos.map((src, i) => `<img src="${escapeHtml(src)}" alt="Фото ${i + 1}" data-photo-full="${escapeHtml(src)}">`).join('')}</div>` : ''}
    <div class="detail-row"><h4>Урок</h4><p>${escapeHtml(f.lesson || '')}</p></div>
    <div class="detail-row"><h4>Автор</h4><p>${escapeHtml(authorName(f))}</p></div>
    ${!owner ? `<div class="rating-row" id="rating-row"><span class="rating-label">Оценить:</span>${[1,2,3,4,5].map(n => `<button class="rating-star" data-rate="${n}">★</button>`).join('')}<span class="rating-avg" id="rating-avg">${f.rating_avg ? '⭐ ' + Number(f.rating_avg).toFixed(1) + ' (' + (f.rating_count||0) + ')' : ''}</span></div>` : ''}
    <div class="owner-actions" id="owner-actions" ${owner ? '' : 'hidden'}>
      ${f.is_anonymous === true && currentUser && f.author_login && String(f.author_login) === String(currentUser.login) ? '<button class="btn btn-outline" id="reveal-btn">Раскрыть имя (снять анонимность)</button>' : ''}
      <button class="btn btn-outline" id="edit-post-btn">Редактировать текст</button>
      <button class="btn btn-outline" id="delete-post-btn">Удалить пост</button>
    </div>
    <div class="share-buttons">
      <button class="btn btn-outline" data-share="open" data-id="${f.id}">Поделиться</button>
    </div>
  `;
  const likes = loadLikes();
  document.getElementById('modal-like-count').textContent = f.likes || 0;
  document.getElementById('modal-like-btn').disabled = likes.includes(f.id);
  document.getElementById('modal-actions').hidden = false;
  document.getElementById('comments-block').hidden = false;
  document.getElementById('comment-form').reset();
  document.getElementById('comment-donation').max = currentUser ? currentUser.balance : 0;
  loadComments(f.id);
  document.getElementById('modal-overlay').hidden = false;
  document.body.style.overflow = 'hidden';
}

document.getElementById('modal-download-btn').addEventListener('click', () => { if (activeFailure) downloadCard(activeFailure); });

// Rating (1-5)
document.getElementById('modal-content').addEventListener('click', async e => {
  const shareBtn = e.target.closest('[data-share]');
  if (shareBtn) {
    e.stopPropagation();
    if (shareBtn.dataset.share === 'open') openShare(shareBtn.dataset.id);
    return;
  }
  const star = e.target.closest('[data-rate]');
  if (star && activeFailure && !isOwner(activeFailure)) {
    if (!currentUser) { showToast('Войдите, чтобы оценивать.', 'error'); return; }
    const score = Number(star.dataset.rate);
    try {
      await api('ratings', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ failure_id: activeFailure.id, user_id: currentUser.id, score }) });
      const all = await api(`ratings?failure_id=eq.${activeFailure.id}`);
      const avg = all.reduce((s, r) => s + r.score, 0) / (all.length || 1);
      await api(`failures?id=eq.${activeFailure.id}`, { method: 'PATCH', body: JSON.stringify({ rating_avg: avg, rating_count: all.length }) });
      activeFailure.rating_avg = avg; activeFailure.rating_count = all.length;
      const rIdx = remoteFailures.findIndex(x => String(x.id) === String(activeFailure.id));
      if (rIdx >= 0) { remoteFailures[rIdx].rating_avg = avg; remoteFailures[rIdx].rating_count = all.length; }
      document.getElementById('rating-avg').textContent = `⭐ ${avg.toFixed(1)} (${all.length})`;
      await updateBalance(10);
      const authorId = activeFailure.user_id;
      if (authorId && String(authorId) !== String(currentUser.id)) {
        const [au] = await api(`users?id=eq.${authorId}`);
        if (au) await api(`users?id=eq.${authorId}`, { method: 'PATCH', body: JSON.stringify({ balance: (au.balance || 0) + 10 }) });
      }
      renderCards();
      showToast('Оценка поставлена! +10 Граблей автору.', 'success');
    } catch (err) {
      const ratings = loadLocalRatings();
      ratings.push({ failure_id: activeFailure.id, user_id: currentUser.id, score, created_at: new Date().toISOString() });
      saveLocalRatings(ratings);
      const all = ratings.filter(r => String(r.failure_id) === String(activeFailure.id));
      const avg = all.reduce((s, r) => s + r.score, 0) / (all.length || 1);
      activeFailure.rating_avg = avg; activeFailure.rating_count = all.length;
      const rIdx = remoteFailures.findIndex(x => String(x.id) === String(activeFailure.id));
      if (rIdx >= 0) { remoteFailures[rIdx].rating_avg = avg; remoteFailures[rIdx].rating_count = all.length; }
      const lIdx = localFailures.findIndex(x => String(x.id) === String(activeFailure.id));
      if (lIdx >= 0) { localFailures[lIdx].rating_avg = avg; localFailures[lIdx].rating_count = all.length; saveLocalFailures(localFailures); }
      const avgEl = document.getElementById('rating-avg');
      if (avgEl) avgEl.textContent = `⭐ ${avg.toFixed(1)} (${all.length})`;
      renderCards();
      showToast('Оценка поставлена (локальный режим)', 'success');
    }
    return;
  }
  if (e.target.closest('#reveal-btn') && activeFailure) {
    if (!currentUser) { showToast('Войдите, чтобы раскрыть имя.', 'error'); return; }
    try {
      await api(`failures?id=eq.${activeFailure.id}`, { method: 'PATCH', body: JSON.stringify({ is_anonymous: false, anonymous: false, author: currentUser.login }) });
      activeFailure.is_anonymous = false; activeFailure.anonymous = false; activeFailure.author = currentUser.login;
      const rIdx = remoteFailures.findIndex(x => String(x.id) === String(activeFailure.id));
      if (rIdx >= 0) { remoteFailures[rIdx].is_anonymous = false; remoteFailures[rIdx].anonymous = false; remoteFailures[rIdx].author = currentUser.login; }
      const lIdx = localFailures.findIndex(x => String(x.id) === String(activeFailure.id));
      if (lIdx >= 0) { localFailures[lIdx].is_anonymous = false; localFailures[lIdx].anonymous = false; localFailures[lIdx].author = currentUser.login; saveLocalFailures(localFailures); saveLocal(localFailures); }
      renderCards(); openDetail(activeFailure);
      showToast('Вы раскрыли себя!', 'success');
    } catch (err) {
      activeFailure.is_anonymous = false; activeFailure.anonymous = false; activeFailure.author = currentUser.login;
      const lIdx = localFailures.findIndex(x => String(x.id) === String(activeFailure.id));
      if (lIdx >= 0) { localFailures[lIdx].is_anonymous = false; localFailures[lIdx].anonymous = false; localFailures[lIdx].author = currentUser.login; saveLocalFailures(localFailures); saveLocal(localFailures); }
      renderCards(); openDetail(activeFailure);
      showToast('Вы раскрыли себя (локальный режим)!', 'success');
    }
    return;
  }
  if (e.target.closest('#delete-post-btn') && activeFailure) {
    if (!confirm('Удалить этот провал?')) return;
    try {
      await api(`failures?id=eq.${activeFailure.id}`, { method: 'DELETE' });
    } catch (err) { showToast(`Ошибка: ${err.message}`, 'error'); return; }
    remoteFailures = remoteFailures.filter(x => String(x.id) !== String(activeFailure.id));
    localFailures = localFailures.filter(x => String(x.id) !== String(activeFailure.id));
    saveLocalFailures(localFailures);
    closeModal();
    renderCards();
    showToast('Провал удалён', 'success');
    return;
  }
  if (e.target.closest('#edit-post-btn') && activeFailure) {
    const story = prompt('Новый текст провала:', activeFailure.story || '');
    if (story === null) return;
    try {
      await api(`failures?id=eq.${activeFailure.id}`, { method: 'PATCH', body: JSON.stringify({ story }) });
      activeFailure.story = story;
      const rIdx = remoteFailures.findIndex(x => String(x.id) === String(activeFailure.id));
      if (rIdx >= 0) remoteFailures[rIdx].story = story;
      renderCards(); openDetail(activeFailure);
      showToast('Пост обновлён!', 'success');
    } catch (err) { showToast(`Ошибка: ${err.message}`, 'error'); }
  }
});

document.getElementById('comment-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (!activeFailure) return;
  const text = document.getElementById('comment-text').value.trim();
  if (!text) return;
  const author = currentUser ? currentUser.login : (document.getElementById('comment-author').value.trim() || 'Анонимно');
  const donation = currentUser ? Math.max(0, Number(document.getElementById('comment-donation').value) || 0) : 0;
  const availableBalance = currentUser ? (currentUser.balance || 0) : 0;
  if (donation > availableBalance) { showToast('Недостаточно Граблей.', 'error'); return; }
  const record = { failure_id: activeFailure.id, author, text, donation };
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/comments`, {
      method: 'POST',
      headers: { ...SUPABASE_HEADERS, Prefer: 'return=representation' },
      body: JSON.stringify(record),
    });
    if (res.status !== 201 && res.status !== 200) {
      const t = await res.text();
      showToast(`Ошибка комментария (${res.status}): ${t}`, 'error');
      return;
    }
    if (donation > 0) {
      await updateBalance(-donation);
      const authorId = activeFailure.user_id;
      if (authorId && String(authorId) !== String(currentUser.id)) {
        const [au] = await api(`users?id=eq.${authorId}`);
        if (au) await api(`users?id=eq.${authorId}`, { method: 'PATCH', body: JSON.stringify({ balance: (au.balance || 0) + donation }) });
      }
    }
    e.target.reset();
    await loadComments(activeFailure.id);
    showToast(donation > 0 ? `Комментарий + 🎁 ${donation} Граблей автору!` : 'Комментарий добавлен!', 'success');
  } catch (err) {
    const local = { id: 'local_c_' + Date.now(), failure_id: activeFailure.id, author, text, donation, created_at: new Date().toISOString() };
    const all = loadLocalComments();
    all.push(local);
    saveLocalComments(all);
    if (donation > 0) await updateBalance(-donation);
    e.target.reset();
    renderComments([...loadCommentsRemoteCache(), ...loadLocalComments().filter(c => String(c.failure_id) === String(activeFailure.id))]);
    showToast('Комментарий добавлен (локальный режим)', 'success');
  }
});

function loadCommentsRemoteCache() {
  const list = document.getElementById('comments-list');
  return list && list.dataset.remote ? (JSON.parse(list.dataset.remote || '[]')) : [];
}

// Like
document.getElementById('modal-like-btn').addEventListener('click', async () => {
  if (!activeFailure) return;
  const likes = loadLikes();
  if (likes.includes(activeFailure.id)) return;
  likes.push(activeFailure.id);
  saveLikes(likes);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/like_failure`, {
      method: 'POST',
      headers: SUPABASE_HEADERS,
      body: JSON.stringify({ failure_id: activeFailure.id }),
    });
    if (!res.ok) {
      const t = await res.text();
      showToast(`Ошибка лайка (${res.status}): ${t}`, 'error');
    } else {
      const data = await res.json();
      if (typeof data === 'number') activeFailure.likes = data;
      else activeFailure.likes = (activeFailure.likes || 0) + 1;
    }
  } catch (err) {
    activeFailure.likes = (activeFailure.likes || 0) + 1;
  }
  const idx = localFailures.findIndex(f => String(f.id) === String(activeFailure.id));
  if (idx >= 0) { localFailures[idx].likes = activeFailure.likes; saveLocal(localFailures); }
  const rIdx = remoteFailures.findIndex(f => String(f.id) === String(activeFailure.id));
  if (rIdx >= 0) remoteFailures[rIdx].likes = activeFailure.likes;
  document.getElementById('modal-like-count').textContent = activeFailure.likes;
  document.getElementById('modal-like-btn').disabled = true;
  renderCards();
  showToast('Реакция добавлена!', 'success');
});

// Theme
const themeToggle = document.getElementById('theme-toggle');
document.documentElement.setAttribute('data-theme', localStorage.getItem('theme') || 'dark');
themeToggle.addEventListener('click', () => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('theme', next);
});

// Submit
document.getElementById('submit-form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const btn = document.getElementById('submit-btn');
  const title = form.elements.title.value.trim();
  const category = form.elements.category.value;
  const moneyLoss = Math.max(0, Number(document.getElementById('failure-money-loss').value) || 0);
  const nonmaterialLoss = document.getElementById('failure-nonmaterial-loss').value.trim();
  const cost = [moneyLoss > 0 ? `${moneyLoss.toLocaleString('ru-RU')} ₽` : '', nonmaterialLoss].filter(Boolean).join(' · ');
  form.elements.cost.value = cost;
  const context = form.elements.context.value.trim();
  const decision = form.elements.decision.value.trim();
  const outcome = form.elements.outcome.value.trim();
  const lesson = form.elements.lesson.value.trim();
  const anonymous = form.elements.anonymous.checked;
  const verified = form.elements.verified.checked;

  if (!currentUser) { showToast('Войдите или зарегистрируйтесь, чтобы публиковать.', 'error'); openAuth(); return; }
  if (!title || !category || !cost || !context || !decision || !outcome || !lesson) {
    showToast('Заполни обязательные поля и укажи цену провала: деньги или нематериальные потери.', 'error');
    return;
  }

  btn.classList.add('loading');

  const uploadedUrls = [];
  for (const src of photos) {
    try {
      const blob = await (await fetch(src)).blob();
      const path = `${currentUser.id}/${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`;
      const up = await fetch(`${SUPABASE_URL}/storage/v1/object/failure-photos/${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          apikey: SUPABASE_ANON_KEY,
          'Content-Type': blob.type || 'image/jpeg',
        },
        body: blob,
      });
      if (up.ok) uploadedUrls.push(`${SUPABASE_URL}/storage/v1/object/public/failure-photos/${path}`);
    } catch { /* пропускаем фото, которое не загрузилось */ }
  }

  const record = {
    title,
    category,
    cost,
    context,
    decision,
    outcome,
    lesson,
    author_name: anonymous ? 'Анонимно' : currentUser.login,
    user_login: anonymous ? null : currentUser.login,
    anonymous,
    status: 'pending',
    likes: 0,
    photos: uploadedUrls,
  };

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/failures`, {
      method: 'POST',
      headers: { ...SUPABASE_HEADERS },
      body: JSON.stringify(record),
    });
    const text = await res.text();
    if (res.status !== 201 && res.status !== 200) {
      btn.classList.remove('loading');
      showToast(`Ошибка публикации (${res.status}): ${text}`, 'error');
      return;
    }
    btn.classList.remove('loading');
    form.reset();
    clearPhotos();
    closeSubmitDialog();
    showToast('Спасибо! Публикация после проверки', 'success');
    return;
  } catch (err) {
    btn.classList.remove('loading');
    showToast(`Сеть недоступна, попробуйте позже: ${err.message}`, 'error');
    return;
  }
});

// Toast
function showToast(msg, type = 'success') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => { toast.classList.add('removing'); setTimeout(() => toast.remove(), 300); }, 5000);
}

// Info modals
const modalData = {
  privacy: { title: 'Конфиденциальность', content: 'Провалы, комментарии и данные профиля могут отправляться в Supabase, подключённый к проекту. Не указывайте пароли, секреты, персональные данные коллег или сведения, которые не готовы сделать публичными. Анонимность скрывает автора на карточке, но не заменяет проверку хранения данных на сервере.' },
  support: { title: 'Поддержка', content: 'Контакты поддержки ещё не настроены. Перед публичным запуском укажи здесь действующую почту или ссылку на канал.' },
  telegram: { title: 'Telegram', content: 'Ссылка на Telegram-канал проекта ещё не добавлена.' },

  recruiters: { title: 'Для рекрутеров', content: 'Пользуйтесь базой провалов с извлечёнными уроками. Лучший предиктор устойчивости — как кандидат справился с кризисом.' },
  about: { title: 'О нас', content: 'КРАШТЕСТ — первая база опыта, ошибок и выводов для профессионалов.' },
  manifesto: { title: 'Манифест', content: 'Идеальные резюме врут. Настоящий рост виден в провалах.' },
  press: { title: 'Пресса', content: 'Для прессы: press@krashtest.example' },
  careers: { title: 'Карьера', content: 'Мы нанимаем! Пишите на jobs@krashtest.example с темой «Провал + урок».' },
  terms: { title: 'Условия', content: 'Публикуйте только реальные провалы с уроками. Запрещены вымысел, клевета, персональные данные третьих лиц.' },
  cookies: { title: 'Куки', content: 'Только необходимые куки (тема, сессия). Никаких трекеров.' },
  rules: { title: 'Правила', content: 'Публикуйте только реальные провалы с извлечёнными уроками. Запрещены вымысел, клевета, персональные данные третьих лиц. Публикация после проверки команды.' },
};
document.querySelectorAll('[data-modal]').forEach(link => {
  link.addEventListener('click', e => {
    e.preventDefault();
    const data = modalData[link.dataset.modal];
    if (!data) return;
    document.getElementById('modal-title').textContent = data.title;
    document.getElementById('modal-content').textContent = data.content;
    document.getElementById('modal-actions').hidden = true;
    document.getElementById('modal-overlay').hidden = false;
    document.body.style.overflow = 'hidden';
  });
});

document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-overlay').addEventListener('click', e => { if (e.target === e.currentTarget) closeModal(); });
function closeModal() { document.getElementById('modal-overlay').hidden = true; document.body.style.overflow = ''; activeFailure = null; if (location.hash) history.replaceState(null, '', location.pathname); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeShare(); closeModal(); closeSidebar(); } });

function openFailureFromHash() {
  const id = location.hash.slice(1);
  if (!id) return;
  const f = allFailures().find(x => String(x.id) === id);
  if (f) openDetail(f);
}
window.addEventListener('hashchange', () => {
  if (location.hash) openFailureFromHash();
});

// Canvas
const canvas = document.getElementById('bg-canvas');
const ctx = canvas.getContext('2d');
let particles = [];
function resize() { canvas.width = window.innerWidth; canvas.height = window.innerHeight; }
resize();
window.addEventListener('resize', resize);
for (let i = 0; i < 60; i++) particles.push({ x: Math.random() * canvas.width, y: Math.random() * canvas.height, r: Math.random() * 2 + 0.5, dx: (Math.random() - 0.5) * 0.3, dy: (Math.random() - 0.5) * 0.3 });
function animate() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  particles.forEach(p => {
    p.x += p.dx; p.y += p.dy;
    if (p.x < 0 || p.x > canvas.width) p.dx *= -1;
    if (p.y < 0 || p.y > canvas.height) p.dy *= -1;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? 'rgba(255,71,87,0.3)' : 'rgba(232,65,66,0.2)'; ctx.fill();
  });
  animFrame = requestAnimationFrame(animate);
}
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let animFrame = null;
function startAnimation() { if (!animFrame && !reduceMotion) animFrame = requestAnimationFrame(animate); }
function stopAnimation() { if (animFrame) { cancelAnimationFrame(animFrame); animFrame = null; } }
document.addEventListener('visibilitychange', () => { if (document.hidden) stopAnimation(); else startAnimation(); });
startAnimation();

// Smooth scroll
document.querySelectorAll('a[href^="#"]').forEach(a => {
  a.addEventListener('click', e => {
    const href = a.getAttribute('href');
    if (href === '#') return;
    const target = document.querySelector(href);
    if (target) { e.preventDefault(); target.scrollIntoView({ behavior: 'smooth' }); }
  });
});

// Auth
function openAuth() { document.getElementById('auth-overlay').hidden = false; document.body.style.overflow = 'hidden'; }
function closeAuth() { document.getElementById('auth-overlay').hidden = true; document.body.style.overflow = ''; }
document.getElementById('auth-btn').addEventListener('click', openAuth);
document.getElementById('auth-close').addEventListener('click', closeAuth);
document.getElementById('auth-overlay').addEventListener('click', e => { if (e.target === e.currentTarget) closeAuth(); });
document.getElementById('logout-btn').addEventListener('click', () => { saveUser(null); currentUser = null; updateBalanceUI(); renderCards(); showToast('Вы вышли.', 'success'); });

function userMatches(u, login) {
  if (!u) return false;
  return String(u.login) === String(login) || String(u.username) === String(login);
}

async function doAuth(register) {
  const login = document.getElementById('auth-login').value.trim();
  const password = document.getElementById('auth-password').value;
  if (!login || !password) { showToast('Введите логин и пароль.', 'error'); return; }
  try {
    if (register) {
      const existing = await api(`users?select=login,username&login=eq.${encodeURIComponent(login)}`);
      const existsByLogin = Array.isArray(existing) && existing.length > 0;
      const existingByUsername = await api(`users?select=login,username&username=eq.${encodeURIComponent(login)}`);
      const existsByUsername = Array.isArray(existingByUsername) && existingByUsername.length > 0;
      if (existsByLogin || existsByUsername) { showToast('Такой логин уже занят.', 'error'); return; }
      const [u] = await api('users', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ login: login, username: login, password, balance: 100 }) });
      currentUser = u; saveUser(u); showToast('Регистрация прошла! Вам начислено 100 Граблей.', 'success');
    } else {
      const byLogin = await api(`users?login=eq.${encodeURIComponent(login)}&password=eq.${encodeURIComponent(password)}`);
      let u = Array.isArray(byLogin) ? byLogin[0] : null;
      if (!u) {
        const byUsername = await api(`users?username=eq.${encodeURIComponent(login)}&password=eq.${encodeURIComponent(password)}`);
        u = Array.isArray(byUsername) ? byUsername[0] : null;
      }
      if (!u || !userMatches(u, login)) { showToast('Неверный логин или пароль.', 'error'); return; }
      currentUser = u; saveUser(u); showToast(`С возвращением, ${u.login || u.username}!`, 'success');
    }
    updateBalanceUI(); closeAuth(); renderCards();
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    if (msg.includes('Failed to fetch') || err instanceof TypeError) {
      localAuth(register, login, password);
    } else {
      showToast(`Ошибка: ${msg}`, 'error');
    }
  }
}

function localAuth(register, login, password) {
  const users = JSON.parse(localStorage.getItem('anti_portfolio_local_users_v1') || '{}');
  if (register) {
    if (users[login]) { showToast('Такой логин уже занят.', 'error'); return; }
    const u = { id: 'local_' + Date.now(), login, username: login, password, balance: 100 };
    users[login] = u;
    localStorage.setItem('anti_portfolio_local_users_v1', JSON.stringify(users));
    currentUser = u; saveUser(u);
    showToast('Регистрация прошла! Вам начислено 100 Граблей. Вход выполнен (локальный режим)', 'success');
  } else {
    const u = users[login];
    if (!u || u.password !== password) { showToast('Неверный логин или пароль.', 'error'); return; }
    currentUser = u; saveUser(u);
    showToast(`Вход выполнен (локальный режим). С возвращением, ${u.login || u.username}!`, 'success');
  }
  updateBalanceUI(); closeAuth(); renderCards();
}
document.getElementById('auth-form').addEventListener('submit', e => { e.preventDefault(); doAuth(false); });
document.getElementById('auth-register').addEventListener('click', () => doAuth(true));

// Sidebar
const SIDEBAR_HIDDEN_KEY = 'sidebarHidden';
const isDesktop = () => window.matchMedia('(min-width: 1024px)').matches;

function openSidebar() {
  document.getElementById('sidebar').classList.add('open');
  document.getElementById('sidebar-overlay').hidden = false;
  document.getElementById('menu-toggle').setAttribute('aria-expanded', 'true');
  document.body.style.overflow = 'hidden';
}
function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebar-overlay').hidden = true;
  document.getElementById('menu-toggle').setAttribute('aria-expanded', 'false');
  if (document.getElementById('modal-overlay').hidden && document.getElementById('auth-overlay').hidden) document.body.style.overflow = '';
}
function toggleSidebar() {
  if (document.getElementById('sidebar').classList.contains('open')) closeSidebar(); else openSidebar();
}

function applySidebarHidden(hidden) {
  document.body.classList.toggle('sidebar-hidden', hidden);
  localStorage.setItem(SIDEBAR_HIDDEN_KEY, hidden ? '1' : '0');
}
function toggleSidebarDesktop() {
  applySidebarHidden(!document.body.classList.contains('sidebar-hidden'));
}
document.getElementById('sidebar-collapse').addEventListener('click', toggleSidebarDesktop);
document.getElementById('sidebar-restore').addEventListener('click', () => applySidebarHidden(false));
applySidebarHidden(localStorage.getItem(SIDEBAR_HIDDEN_KEY) === '1');

document.getElementById('menu-toggle').addEventListener('click', toggleSidebar);
document.getElementById('sidebar-overlay').addEventListener('click', closeSidebar);
function openProfile(login) {
  switchSection('profile');
  loadProfile(login);
}

async function loadProfile(login) {
  const guest = document.getElementById('profile-guest');
  const body = document.getElementById('profile-body');
  const isOther = !!login;
  const targetLogin = isOther ? login : (currentUser ? currentUser.login : null);
  if (!isOther && !currentUser) {
    guest.hidden = false;
    body.hidden = true;
    return;
  }
  guest.hidden = true;
  body.hidden = false;
  document.getElementById('profile-login').textContent = targetLogin;
  const saveBtn = document.getElementById('profile-save');
  const bioEl = document.getElementById('profile-bio');
  const bioView = document.getElementById('profile-bio-view');
  const bioLabel = document.querySelector('label[for="profile-bio"]');
  const statusEl = document.getElementById('profile-status');
  const counter = document.getElementById('profile-counter');
  const bioRow = saveBtn ? saveBtn.parentElement : null;
  const addFriendWrap = document.getElementById('profile-add-friend-wrap');
  const addFriendBtn = document.getElementById('profile-add-friend');
  if (isOther) {
    if (saveBtn) saveBtn.hidden = true;
    if (bioEl) bioEl.hidden = true;
    if (bioView) bioView.hidden = false;
    if (bioLabel) bioLabel.hidden = true;
    if (statusEl) statusEl.hidden = true;
    if (counter) counter.hidden = true;
    if (bioRow) bioRow.hidden = true;
    if (addFriendWrap) addFriendWrap.hidden = false;
    if (addFriendBtn) { addFriendBtn.disabled = false; addFriendBtn.textContent = 'Добавить в друзья'; addFriendBtn.dataset.login = targetLogin; }
  } else {
    if (saveBtn) saveBtn.hidden = false;
    if (bioEl) bioEl.hidden = false;
    if (bioView) bioView.hidden = true;
    if (bioLabel) bioLabel.hidden = false;
    if (statusEl) statusEl.hidden = false;
    if (counter) counter.hidden = false;
    if (bioRow) bioRow.hidden = false;
    if (addFriendWrap) addFriendWrap.hidden = true;
  }
  try {
    const [users, fails, friends] = await Promise.all([
      isOther
        ? api(`users?login=eq.${encodeURIComponent(targetLogin)}&select=login,created_at,bio`)
        : api(`users?id=eq.${currentUser.id}&select=login,created_at,bio`),
      api(`failures?user_login=eq.${encodeURIComponent(targetLogin)}&status=eq.approved&select=id`),
      api(`friends?user_login=eq.${encodeURIComponent(targetLogin)}&select=id`)
    ]);
    const u = users[0] || {};
    document.getElementById('profile-created').textContent = u.created_at ? new Date(u.created_at).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
    document.getElementById('profile-bio').value = u.bio || '';
    if (bioView) bioView.textContent = u.bio || '';
    document.getElementById('profile-counter').textContent = (u.bio || '').length + ' / 200';
    document.getElementById('profile-failures').textContent = fails.length;
    document.getElementById('profile-friends').textContent = friends.length;
    const career = isOther ? {} : loadCareerProfile();
    const careerFields = {
      specialization: 'profile-specialization', grade: 'profile-grade', github: 'profile-github',
      telegram: 'profile-telegram', linkedin: 'profile-linkedin', resume: 'profile-resume'
    };
    Object.entries(careerFields).forEach(([key, id]) => { const input = document.getElementById(id); if (input) input.value = career[key] || ''; });
    document.getElementById('profile-open-to-work').checked = Boolean(career.openToWork);
    document.getElementById('career-edit-fields').hidden = isOther;
    document.getElementById('profile-save-wrap').hidden = isOther;
    document.getElementById('career-view').hidden = !isOther;
    document.getElementById('career-view').textContent = 'Карьерная информация автора недоступна.';
    renderAchievements(fails.length, allFailures().filter(f => isOwner(f)));
    if (!isOther) loadIncomingRequests();
  } catch (e) {
    document.getElementById('profile-status').textContent = 'Не удалось загрузить профиль';
  }
}

function renderAchievements(count, failures) {
  const box = document.getElementById('achievement-list');
  if (!box) return;
  const expensive = failures.some(f => numericLoss(f) >= 100000);
  const popular = failures.some(f => (Number(f.likes) || 0) >= 10);
  const items = [
    { icon: '🪜', title: 'Первые грабли', desc: 'Опубликовал(а) первый провал', unlocked: count > 0 },
    { icon: '💸', title: 'Дорогой урок', desc: 'Потери от 100 000 ₽', unlocked: expensive },
    { icon: '🤝', title: 'Любимец публики', desc: 'История собрала 10 реакций', unlocked: popular },
  ];
  box.innerHTML = items.map(a => `<div class="achievement ${a.unlocked ? 'is-unlocked' : ''}"><span class="achievement-icon">${a.icon}</span><div><strong>${a.title}</strong><small>${a.desc}</small></div><span class="achievement-state">${a.unlocked ? 'Получено' : 'В процессе'}</span></div>`).join('');
}

document.getElementById('profile-save').addEventListener('click', async () => {
  if (!currentUser) return;
  const status = document.getElementById('profile-status');
  const bio = document.getElementById('profile-bio').value.trim().slice(0, 200);
  const career = {
    specialization: document.getElementById('profile-specialization').value.trim(),
    grade: document.getElementById('profile-grade').value.trim(),
    github: document.getElementById('profile-github').value.trim(),
    telegram: document.getElementById('profile-telegram').value.trim(),
    linkedin: document.getElementById('profile-linkedin').value.trim(),
    resume: document.getElementById('profile-resume').value.trim(),
    openToWork: document.getElementById('profile-open-to-work').checked,
  };
  saveCareerProfile(career);
  try {
    await api(`users?id=eq.${currentUser.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ bio })
    });
    status.textContent = 'Профиль сохранён. Карьерные данные — в этом браузере.';
  } catch (e) {
    status.textContent = 'Карьерные данные сохранены в этом браузере; описание профиля не удалось синхронизировать.';
  }
});

document.getElementById('profile-bio').addEventListener('input', (e) => {
  document.getElementById('profile-counter').textContent = e.target.value.length + ' / 200';
});

async function sendFriendRequest(targetLogin) {
  if (!currentUser) { showToast('Войдите, чтобы добавлять друзей.', 'error'); return; }
  if (!targetLogin) return;
  if (String(targetLogin) === String(currentUser.login)) { showToast('Нельзя добавить самого себя', 'error'); return; }
  try {
    const existing = await api(`friends?or=(and(user_login=eq.${encodeURIComponent(currentUser.login)},friend_login=eq.${encodeURIComponent(targetLogin)}),and(user_login=eq.${encodeURIComponent(targetLogin)},friend_login=eq.${encodeURIComponent(currentUser.login)}))&select=id,status`);
    if (Array.isArray(existing) && existing.length) {
      showToast(existing[0].status === 'accepted' ? 'Вы уже друзья' : 'Заявка уже отправлена', 'error');
      return;
    }
    const [u] = await api(`users?login=eq.${encodeURIComponent(targetLogin)}&select=id`);
    if (!u) { showToast('Пользователь не найден', 'error'); return; }
    await api('friends', { method: 'POST', body: JSON.stringify({ user_login: currentUser.login, friend_login: targetLogin, status: 'pending' }) });
    showToast('Заявка отправлена', 'success');
    return true;
  } catch (err) {
    showToast(`Ошибка: ${err.message}`, 'error');
    return false;
  }
}

document.getElementById('profile-add-friend').addEventListener('click', async (e) => {
  const btn = e.target;
  const ok = await sendFriendRequest(btn.dataset.login);
  if (ok) { btn.textContent = 'Заявка отправлена'; btn.disabled = true; }
});

document.getElementById('friend-send-btn').addEventListener('click', async () => {
  const input = document.getElementById('friend-login-input');
  const status = document.getElementById('friend-send-status');
  const login = input.value.trim();
  if (!login) return;
  status.textContent = '';
  const ok = await sendFriendRequest(login);
  if (ok) { input.value = ''; status.textContent = 'Заявка отправлена'; }
});

async function loadIncomingRequests() {
  const box = document.getElementById('friend-incoming');
  if (!box || !currentUser) return;
  try {
    const list = await api(`friends?friend_login=eq.${encodeURIComponent(currentUser.login)}&status=eq.pending&select=id,user_login,created_at`);
    if (!Array.isArray(list) || !list.length) { box.innerHTML = '<p class="form-note">Входящих заявок нет</p>'; return; }
    box.innerHTML = list.map(r => `
      <div class="incoming-request" data-id="${r.id}">
        <span>${escapeHtml(r.user_login)}</span>
        <button type="button" class="btn btn-primary" data-friend-accept="${r.id}">Принять</button>
        <button type="button" class="btn btn-outline" data-friend-decline="${r.id}">Отклонить</button>
      </div>`).join('');
  } catch (err) {
    box.innerHTML = '<p class="form-note">Не удалось загрузить заявки</p>';
  }
}

document.getElementById('friend-incoming').addEventListener('click', async (e) => {
  const accept = e.target.closest('[data-friend-accept]');
  const decline = e.target.closest('[data-friend-decline]');
  try {
    if (accept) {
      await api(`friends?id=eq.${accept.dataset.friendAccept}`, { method: 'PATCH', body: JSON.stringify({ status: 'accepted' }) });
      showToast('Заявка принята', 'success');
    } else if (decline) {
      await api(`friends?id=eq.${decline.dataset.friendDecline}`, { method: 'DELETE' });
      showToast('Заявка отклонена', 'success');
    } else return;
    loadIncomingRequests();
  } catch (err) { showToast(`Ошибка: ${err.message}`, 'error'); }
});

function switchSection(section) {
  document.querySelectorAll('.site-section').forEach(el => { el.hidden = el.id !== 'section-' + section; });
  if (section === 'profile') loadProfile();
  document.querySelectorAll('.sidebar-link').forEach(l => l.classList.toggle('active', l.dataset.section === section));
  if (section === 'home') window.scrollTo({ top: 0, behavior: 'smooth' });
}

document.querySelectorAll('.sidebar-link').forEach(link => {
  link.addEventListener('click', e => {
    e.preventDefault();
    switchSection(link.dataset.section);
    closeSidebar();
  });
});

document.getElementById('go-gallery').addEventListener('click', e => { e.preventDefault(); switchSection('failures'); });
document.getElementById('cta-go-failures').addEventListener('click', e => { e.preventDefault(); openSubmitDialog(); });
function openSubmitDialog() {
  document.getElementById('submit-overlay').hidden = false;
  document.body.style.overflow = 'hidden';
  document.getElementById('failure-title').focus();
}
function closeSubmitDialog() {
  document.getElementById('submit-overlay').hidden = true;
  document.body.style.overflow = '';
}
document.querySelectorAll('a[href="#submit"], #open-submit-modal, #open-submit-modal-header').forEach(btn => {
  btn.addEventListener('click', e => { e.preventDefault(); openSubmitDialog(); });
});
document.getElementById('submit-close').addEventListener('click', closeSubmitDialog);
document.getElementById('submit-overlay').addEventListener('click', e => { if (e.target === e.currentTarget) closeSubmitDialog(); });
document.getElementById('weekly-more').addEventListener('click', e => { e.preventDefault(); switchSection('failures'); });
document.getElementById('weekly-grid').addEventListener('click', e => {
  const card = e.target.closest('[data-id]');
  if (!card) return;
  const f = allFailures().find(x => String(x.id) === String(card.dataset.id));
  if (f) { location.hash = '#' + f.id; openDetail(f); }
});
document.getElementById('weekly-grid').addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.closest('[data-id]')?.click(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSubmitDialog(); });

function renderRoadmapVotes() {
  let votes = {};
  try { votes = JSON.parse(localStorage.getItem(ROADMAP_VOTES_KEY) || '{}'); } catch { votes = {}; }
  document.querySelectorAll('[data-roadmap-vote]').forEach(btn => {
    const key = btn.dataset.roadmapVote;
    const count = Number(localStorage.getItem(`${ROADMAP_VOTES_KEY}:${key}`) || 0);
    btn.querySelector('span').textContent = count;
    if (votes[`${currentUser?.id || 'guest'}:${key}`]) { btn.disabled = true; btn.classList.add('voted'); }
  });
}
document.querySelectorAll('[data-roadmap-vote]').forEach(btn => btn.addEventListener('click', async () => {
  if (!currentUser) { showToast('Войди, чтобы проголосовать Граблями.', 'error'); openAuth(); return; }
  const key = btn.dataset.roadmapVote;
  let votes = {};
  try { votes = JSON.parse(localStorage.getItem(ROADMAP_VOTES_KEY) || '{}'); } catch { votes = {}; }
  const userKey = `${currentUser.id || currentUser.login}:${key}`;
  if (votes[userKey]) return;
  if ((Number(currentUser.balance) || 0) < 5) { showToast('Нужно 5 Граблей для голоса.', 'error'); return; }
  votes[userKey] = true;
  localStorage.setItem(ROADMAP_VOTES_KEY, JSON.stringify(votes));
  const countKey = `${ROADMAP_VOTES_KEY}:${key}`;
  localStorage.setItem(countKey, String(Number(localStorage.getItem(countKey) || 0) + 1));
  await updateBalance(-5);
  renderRoadmapVotes();
  showToast('Голос принят! −5 Граблей.', 'success');
}));

// Init
switchSection('home');
renderRoadmapVotes();
(async () => { updateBalanceUI(); await fetchStats(); await fetchRemote(); renderCards(); openFailureFromHash(); })();