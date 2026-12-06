import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, waitFor, tick, fill, registerUser } from './helpers.mjs';

async function clickLogout(document, id = 'profile-logout') {
  document.getElementById(id).click();
  await waitFor(() => !document.getElementById('confirm-overlay').hidden);
  document.getElementById('confirm-accept').click();
  await tick();
}

test('парсинг тегов и логинов; старые поля цены провала полностью игнорируются', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { parseTags, extractLogin, normalizeFailure } = app.window.Krashtest;

  assert.equal(app.window.Krashtest.extractLosses, undefined, 'парсер цены провала удалён');
  const legacy = normalizeFailure({
    id: 'legacy_price',
    title: 'Старая запись из БД',
    cost: '500 000 ₽ · увольнение, 3 ночи без сна',
    money_loss: 500000,
    money_range: 'gt1m',
    nonmaterial_loss: '2 бессонные ночи',
  });
  assert.equal(legacy.moneyText, undefined);
  assert.equal(legacy.moneyRange, undefined);
  assert.equal(legacy.moneyEstimate, undefined);
  assert.equal(legacy.nonmaterialLoss, undefined);

  assert.deepEqual([...parseTags('#Python, выгорание, python, c++, <script>, a')], ['python', 'выгорание', 'c++', 'script', 'a']);
  assert.equal(extractLogin('http://localhost:4173/u/8734627868'), '8734627868');
  assert.equal(extractLogin('8734627868'), '8734627868');
});

test('на сайте нигде нет цены провала: главная, карточки, модалка, страница истории и форма', async (t) => {
  const app = await createApp({
    storage: {
      krashtest_failure_meta_v1: {
        local_demo_1: { money_range: 'gt1m', nonmaterial_loss: 'Скрытые старые потери', cost: '9 999 999 ₽' },
      },
    },
  });
  t.after(() => app.close());
  const { document } = app;

  assert.equal(document.getElementById('stat-cost'), null, 'счётчик оценённых потерь удалён');
  assert.ok(document.getElementById('stat-lessons'), 'вместо потерь показываем отметки «Полезный урок»');
  assert.ok(!document.querySelector('.hero-stats').textContent.includes('₽'));
  assert.equal(document.querySelector('.loss-box'), null);
  assert.equal(document.getElementById('failure-nonmaterial-loss'), null);
  assert.equal(document.getElementById('failure-cost'), null);
  assert.equal(document.querySelector('[name="money_range"]'), null);
  assert.equal(document.querySelector('#weekly-feature .cost-pill, #weekly-feature .card-costs'), null);

  document.querySelector('.sidebar-link[data-section="failures"]').click();
  await tick();
  assert.equal(document.querySelectorAll('#failures-grid .cost-pill, #failures-grid .card-costs').length, 0, 'на карточках музея нет плашек цены');
  assert.ok(!document.getElementById('failures-grid').textContent.includes('💰'));

  document.querySelector('#failures-grid [data-card-id="local_demo_1"]').click();
  await waitFor(() => !document.getElementById('modal-overlay').hidden);
  const modal = document.getElementById('modal-content');
  assert.equal(modal.querySelector('.cost-grid, .cost-box'), null, 'в модалке истории нет блока «Цена провала»');
  assert.ok(!/Цена провала|Нематериальное|9 999 999|Скрытые старые потери/.test(modal.textContent));

  document.getElementById('modal-open-full').click();
  await waitFor(() => app.window.location.pathname === '/fail/local_demo_1' && Boolean(document.querySelector('#fail-page-body .story-article')));
  const page = document.getElementById('fail-page-body');
  assert.equal(page.querySelector('.cost-grid, .cost-box'), null, 'на /fail/:id нет блока цены');
  assert.ok(!/Цена провала|Нематериальное|9 999 999|Скрытые старые потери/.test(page.textContent));
  assert.equal(app.errors.length, 0);
});

test('главная, футер, единая CTA, тултипы сленга и отсутствие мёртвых ссылок', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document } = app;

  assert.equal(document.querySelector('[data-current-year]').textContent, String(new Date().getFullYear()));
  const bodyText = document.body.textContent;
  for (const dead of ['Пресса', 'Рекрутерам', 'Манифест', 'Опубликовать в музей', 'Добавить мой провал']) {
    assert.ok(!bodyText.includes(dead), `не должно быть «${dead}»`);
  }
  assert.match(document.querySelector('#cta-title').parentElement.textContent, /Добавить провал/);
  assert.ok(document.querySelector('#weekly-feature .feature-card'));
  assert.ok(document.querySelector('#weekly-feature .feature-lesson blockquote'));
  assert.equal(document.querySelector('#gallery-title .term'), null, 'заголовок «Музей провалов» без красного подчёркивания сленга');
  assert.equal(document.querySelectorAll('h1 .term, h2 .term, h3 .term').length, 0, 'ни один заголовок не подчёркнут красным');
  assert.ok(document.querySelector('#gallery-title .hint-tip[data-tooltip*="Музей —"]'), 'подсказка музея перенесена в кнопку ?');
  assert.ok(document.querySelector('[data-tooltip*="сигнал"]') || document.querySelector('[data-tooltip*="Сигнал —"]'));
  assert.equal(app.errors.length, 0);
});

test('кнопка «Добавить провал» остаётся только на главной и в «Музее провалов»', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window } = app;

  const assertCtaPlacement = (allowedSection) => {
    assert.equal(document.querySelectorAll('#sidebar [data-open-submit]').length, 0, 'в боковом меню нет кнопки добавления');
    assert.equal(document.querySelectorAll('#submit-overlay [data-open-submit]').length, 0);
    for (const sectionId of ['section-fail', 'section-profile', 'section-updates']) {
      assert.equal(document.querySelectorAll(`#${sectionId} [data-open-submit]`).length, 0, `в ${sectionId} нет кнопки добавления`);
    }
    for (const btn of document.querySelectorAll('[data-open-submit]')) {
      const ownerSection = btn.closest('.site-section');
      assert.ok(!ownerSection || ['section-home', 'section-failures'].includes(ownerSection.id), `кнопка лежит в запрещённой секции: ${btn.outerHTML}`);
      if (!btn.closest('[hidden]')) {
        const label = btn.textContent.replace(/[＋+\s]+/g, ' ').trim();
        assert.equal(label, 'Добавить провал', 'единое название кнопки');
        assert.ok(Boolean(allowedSection) && (btn.id === 'nav-add-btn' || ownerSection?.id === allowedSection), `видимая кнопка вне разрешённой секции: ${btn.outerHTML}`);
      }
    }
    assert.equal(document.getElementById('nav-add-btn').hidden, !allowedSection, 'кнопка в шапке показана только на главной и в провалах');
  };

  assertCtaPlacement('section-home');

  document.querySelector('.sidebar-link[data-section="failures"]').click();
  await tick();
  assertCtaPlacement('section-failures');
  assert.equal(document.querySelector('#section-failures .page-header [data-open-submit]').hidden, false);

  document.querySelector('#failures-grid [data-action="open-full"], #failures-grid .failure-card').click();
  if (!window.location.pathname.startsWith('/fail/')) {
    document.getElementById('modal-open-full').click();
  }
  await waitFor(() => window.location.pathname.startsWith('/fail/'));
  assert.equal(window.Krashtest.getState().currentSection, 'fail');
  assertCtaPlacement(null);

  document.querySelector('.sidebar-link[data-section="updates"]').click();
  await tick();
  assert.equal(window.Krashtest.getState().currentSection, 'updates');
  assertCtaPlacement(null);

  document.querySelector('.sidebar-link[data-section="profile"]').click();
  await tick();
  assertCtaPlacement(null);

  await registerUser(app, 'cta_checker');
  document.getElementById('nav-profile-btn').click();
  await waitFor(() => !document.getElementById('profile-body').hidden);
  assert.match(document.getElementById('author-analytics-list').textContent, /Здесь пока тихо/);
  assertCtaPlacement(null);

  window.history.pushState({}, '', '/u/kirill.demo');
  window.dispatchEvent(new window.PopStateEvent('popstate'));
  await waitFor(() => document.getElementById('profile-login').textContent === 'kirill.demo');
  assertCtaPlacement(null);
  assert.equal(app.errors.length, 0);
});

test('музей: фильтр по тегу, поиск и сортировка «Популярные»', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document } = app;

  document.querySelector('[data-section-link="failures"]').click();
  await tick();
  assert.equal(document.getElementById('section-failures').hidden, false);
  assert.equal(document.querySelectorAll('#failures-grid .failure-card').length, 8);

  document.querySelector('#popular-tags [data-tag="миграции"]').click();
  await tick();
  assert.equal(document.querySelectorAll('#failures-grid .failure-card').length, 1);
  assert.equal(document.getElementById('tag-filter-bar').hidden, false);

  document.getElementById('reset-filters').click();
  fill(document, 'museum-sort', 'popular');
  await tick();
  const firstTitle = document.querySelector('#failures-grid .failure-card-title').textContent;
  assert.match(firstTitle, /Откатил миграцию/);
});

test('новые жизненные категории в форме, фильтрах музея и маппинг старых кодов', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window } = app;
  const { normalizeCategory, normalizeFailure } = window.Krashtest;

  const expected = [
    ['love', '💔 Любовь и бывшие'],
    ['friendship', '🤝 Дружба и доверие'],
    ['family', '🏠 Семья и быт'],
    ['work', '💼 Работа и карьера'],
    ['money', '💸 Деньги и долги'],
    ['mind', '🧠 Себя не понял'],
    ['chaos', '🌪️ Дичь и случай'],
  ];

  // Форма: 7 категорий + скрытый в выпадающем списке пустой пункт-приглашение
  const options = [...document.querySelectorAll('#failure-category option')];
  assert.equal(options[0].value, '');
  assert.equal(options[0].disabled, true);
  assert.equal(options[0].hidden, true, '«Выберите категорию» не дублируется внутри открытого списка');
  assert.deepEqual(options.slice(1).map((o) => o.value), expected.map(([slug]) => slug));
  assert.match(document.querySelector('#failure-category option[value="mind"]').textContent, /психология, выгорание, загоны, здоровье/);
  assert.match(document.querySelector('#failure-category option[value="chaos"]').textContent, /бытовые фейлы, тусовки, поездки/);

  // Старые коды из БД / localStorage / черновиков переводятся в новые категории
  assert.equal(normalizeCategory('production'), 'work');
  assert.equal(normalizeCategory('techdebt'), 'work');
  assert.equal(normalizeCategory('career'), 'work');
  assert.equal(normalizeCategory('rejections'), 'work');
  assert.equal(normalizeCategory('startup'), 'money');
  assert.equal(normalizeCategory('other'), 'chaos');
  assert.equal(normalizeCategory('love'), 'love');
  assert.equal(normalizeFailure({ id: 'legacy', category: 'production' }).category, 'work');

  // Музей: каждый из 7 новых фильтров находит хотя бы один экспонат нужной категории
  document.querySelector('.sidebar-link[data-section="failures"]').click();
  await tick();
  for (const [slug, label] of expected) {
    const filterBtn = document.querySelector(`.filter-btn[data-filter="${slug}"]`);
    assert.ok(filterBtn, `фильтр ${slug}`);
    assert.equal(filterBtn.textContent.trim(), label);
    filterBtn.click();
    await tick();
    const cards = [...document.querySelectorAll('#failures-grid .failure-card')];
    assert.ok(cards.length >= 1, `есть демо-экспонат для ${slug}`);
    for (const card of cards) {
      assert.equal(card.querySelector('.category-tag').textContent.trim(), label);
    }
  }
  assert.equal(app.errors.length, 0);
});

test('новая категория при старом CHECK на сервере не теряется — сохраняется локально', async (t) => {
  const jsonResponse = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) });
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('/rest/v1/failures') && String(opts.method || 'GET').toUpperCase() === 'POST') {
      return jsonResponse(400, {
        code: '23514',
        message: 'new row for relation "failures" violates check constraint "failures_category_check"',
        details: "Failing row contains (..., love, ...)",
      });
    }
    if (u.includes('/rest/v1/failures')) {
      return jsonResponse(200, [{
        id: 'remote_seed', title: 'Существующая история', category: 'work', status: 'approved',
        context: 'Контекст', decision: 'Решение', outcome: 'Итог', lesson: 'Урок',
        likes: 1, author: 'seed', user_login: 'seed', created_at: '2026-12-01T10:00:00Z',
      }]);
    }
    return jsonResponse(200, []);
  };
  const app = await createApp({
    storage: { anti_portfolio_user_v1: { id: '77', login: 'legacy_db_user', balance: 100 } },
    fetchImpl,
  });
  t.after(() => app.close());
  const { document, window } = app;
  await waitFor(() => window.Krashtest.getState().remoteOnline === true);

  document.getElementById('nav-add-btn').click();
  await waitFor(() => !document.getElementById('submit-overlay').hidden);
  fill(document, 'failure-title', 'Проверка сохранения при старой схеме БД');
  fill(document, 'failure-category', 'love');
  fill(document, 'failure-context', 'Давний контекст отношений, о котором хочется рассказать честно.');
  document.getElementById('form-next-btn').click();
  fill(document, 'failure-decision', 'Решил вернуться без обсуждения правил и границ.');
  fill(document, 'failure-outcome', 'Снова повторились те же конфликты.');
  fill(document, 'failure-lesson', 'Сначала новые договорённости, потом возвращение.');
  document.getElementById('submit-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById('submit-overlay').hidden);
  await tick();

  assert.equal(window.Krashtest.getState().currentView, 'mine');
  const card = document.querySelector('#failures-grid .failure-card');
  assert.ok(card, 'история видна в «Моих провалах»');
  assert.equal(card.querySelector('.category-tag').textContent.trim(), '💔 Любовь и бывшие');
  assert.match(document.querySelector('.toast-container').textContent, /ещё не обновлён список категорий/);
  assert.equal(app.errors.length, 0);
});

test('модалка провала: 4 блока, яркий урок, галерея, одна реакция и отдельная поддержка', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document } = app;

  document.querySelector('#weekly-feature [data-action="open-detail"]').click();
  await waitFor(() => !document.getElementById('modal-overlay').hidden);
  await waitFor(() => document.querySelectorAll('#modal-content .comment-item').length >= 2);

  const content = document.getElementById('modal-content');
  const blockTitles = [...content.querySelectorAll('.story-block-title')].map((el) => el.textContent.trim());
  assert.deepEqual(blockTitles, ['Контекст', 'Моё решение', 'Итог', 'Главный урок']);
  assert.ok(content.querySelector('.lesson-card .lesson-quote'));
  assert.equal(content.querySelectorAll('.detail-photos img').length, 2);
  assert.equal(content.querySelectorAll('[data-rate], .rating-star').length, 0);
  assert.equal(content.querySelectorAll('#comment-author, #comment-donation').length, 0);
  assert.ok(content.querySelector('.support-card'));
  assert.ok(!content.querySelector('.comment-form .support-card'));
  assert.equal(content.querySelectorAll('.author-badge').length, 1, 'бейдж «Автор» у комментария автора');
  assert.match(content.querySelector('[data-action="like"]').textContent, /Полезный урок/);

  // Единая реакция синхронна с музеем
  const likeBtn = content.querySelector('[data-action="like"]');
  likeBtn.click();
  await tick();
  assert.equal(document.querySelector('#modal-content [data-action="like"]').getAttribute('aria-pressed'), 'true');
  assert.match(document.querySelector('#modal-content [data-action="like"]').textContent, /❤️/);
});

test('полная страница /fail/:id, мета-теги, шеринг и навигация дальше', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window, origin } = app;

  document.querySelector('#weekly-feature [data-action="open-full"]').click();
  await waitFor(() => window.location.pathname === '/fail/local_demo_1');
  await tick();

  assert.equal(document.getElementById('section-fail').hidden, false);
  assert.match(document.title, /Откатил миграцию.*КРАШТЕСТ/);
  assert.equal(document.getElementById('meta-canonical').getAttribute('href'), `${origin}/fail/local_demo_1`);
  assert.ok(document.querySelector('#fail-page-body .next-exhibit-card'));

  document.querySelector('#fail-page-body [data-action="share"]').click();
  await tick();
  assert.equal(document.getElementById('share-url-input').value, `${origin}/fail/local_demo_1`);
  assert.ok(document.querySelector('[data-share-action="telegram"]'));
  assert.ok(document.querySelector('[data-share-action="vk"]'));
  assert.ok(document.querySelector('[data-share-action="download"]'), 'PNG живёт в меню «Поделиться»');
});

test('прямой заход по /fail/:id сразу открывает страницу истории', async (t) => {
  const app = await createApp({ path: '/fail/local_demo_3' });
  t.after(() => app.close());
  await waitFor(() => Boolean(app.document.querySelector('#fail-page-body .story-article')));
  assert.equal(app.document.getElementById('section-fail').hidden, false);
  assert.match(app.document.querySelector('#fail-page-body .story-title').textContent, /опционы/i);
  assert.ok(app.document.querySelector('#fail-page-body [data-action="offer-job"]'), 'кнопка «Предложить работу» у открытого автора');
});

test('комментарий не списывает Грабли; перевод требует отдельного подтверждения', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document } = app;
  await registerUser(app, 'reader_01');
  assert.equal(app.window.Krashtest.getState().currentUser.balance, 100);

  document.querySelector('#weekly-feature [data-action="open-detail"]').click();
  await waitFor(() => Boolean(document.querySelector('#modal-content [data-comment-form]')));
  await tick();

  // Комментарий от имени профиля + галочка анонимности, без поля имени и доната
  assert.match(document.querySelector('[data-comment-identity]').textContent, /reader_01/);
  const anon = document.querySelector('[data-comment-anon]');
  anon.checked = true;
  anon.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.equal(document.querySelector('[data-comment-identity]').textContent, 'Анонимно');

  fill(document, 'failure-title', ''); // не влияет на открытую модалку
  const textarea = document.querySelector('#modal-content [data-comment-input]');
  textarea.value = 'Очень полезный разбор, спасибо!';
  document.querySelector('#modal-content [data-comment-form]').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById('modal-content').textContent.includes('Очень полезный разбор'));
  assert.equal(app.window.Krashtest.getState().currentUser.balance, 100, 'комментарий бесплатный');
  assert.match(document.querySelector('#modal-content .comments-list').textContent, /Анонимно/);

  // Поддержка: до подтверждения баланс не меняется
  document.querySelector('#modal-content [data-action="tip-preset"][data-amount="25"]').click();
  document.querySelector('#modal-content [data-action="tip-send"]').click();
  await waitFor(() => !document.getElementById('confirm-overlay').hidden);
  assert.equal(app.window.Krashtest.getState().currentUser.balance, 100, 'до подтверждения списания нет');

  document.getElementById('confirm-accept').click();
  await waitFor(() => app.window.Krashtest.getState().currentUser.balance === 75);
  assert.equal(document.getElementById('balance-value').textContent, '75');
});

test('форма: 2 шага, необязательные деньги, счётчики, предпросмотр, черновик и отправка на проверку', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window } = app;
  await registerUser(app, 'author_new');

  document.querySelector('.hero [data-open-submit]').click();
  await tick();
  assert.equal(document.getElementById('submit-overlay').hidden, false);
  assert.equal(document.getElementById('form-step-1').hidden, false);
  assert.equal(document.getElementById('form-step-2').hidden, true);
  assert.equal(document.getElementById('failure-verified'), null, 'верификация перенесена в профиль');
  for (const id of ['failure-title', 'failure-tags', 'failure-context', 'failure-decision', 'failure-outcome', 'failure-lesson']) {
    const field = document.getElementById(id);
    assert.equal(field.getAttribute('placeholder'), null, `внутри #${id} нет подсказки`);
    assert.equal(field.value, '', `#${id} пустое при открытии`);
  }
  assert.equal(document.querySelector('#submit-form .loss-box, #submit-form [name="money_range"], #failure-nonmaterial-loss'), null, 'блока «Цена провала» нет в форме');

  // Пустой шаг 1 не пускает дальше, но короткий заголовок уже валиден
  fill(document, 'failure-title', '');
  document.getElementById('form-next-btn').click();
  await tick();
  assert.equal(document.getElementById('form-step-2').hidden, true);
  assert.equal(document.getElementById('error-failure-title').hidden, false);

  // Короткий контекст «я их унизил» (11 символов) больше не даёт красной ошибки
  fill(document, 'failure-title', 'Коротко');
  fill(document, 'failure-category', 'work');
  fill(document, 'failure-context', 'я их унизил');
  assert.equal(document.getElementById('error-failure-title').hidden, true);
  assert.equal(document.querySelector('[data-field-group="context"]').classList.contains('is-invalid'), false);
  document.getElementById('form-next-btn').click();
  await tick();
  assert.equal(document.getElementById('form-step-2').hidden, false, 'контекст в 11 символов пропускает на шаг 2');
  document.getElementById('form-back-btn').click();
  await tick();

  fill(document, 'failure-title', 'Уронил очередь сообщений перед релизом');
  fill(document, 'failure-category', 'work');
  fill(document, 'failure-tags', 'rabbitmq, релиз');
  fill(document, 'failure-context', 'Backend-разработчик в банке, готовили ночной релиз платёжного шлюза.');
  assert.ok(document.querySelector('[data-field-group="title"]').classList.contains('is-valid'), 'зелёная галочка');
  assert.equal(document.querySelector('[data-counter-for="failure-title"]').textContent, String('Уронил очередь сообщений перед релизом'.length));

  document.getElementById('form-next-btn').click();
  await tick();
  assert.equal(document.getElementById('form-step-2').hidden, false);

  fill(document, 'failure-decision', 'Пересоздал vhost без проверки неподтверждённых сообщений.');
  assert.equal(document.querySelector('[data-counter-for="failure-decision"]').textContent, String('Пересоздал vhost без проверки неподтверждённых сообщений.'.length));
  fill(document, 'failure-outcome', 'Часть задач на уведомления потерялась, догоняли вручную 3 часа.');
  fill(document, 'failure-lesson', 'Сначала переводим consumers в drain и проверяем ready/unacked метрики.');

  assert.match(document.getElementById('form-card-preview').textContent, /Уронил очередь сообщений/);
  assert.match(document.getElementById('form-card-preview').textContent, /#rabbitmq/);

  document.getElementById('save-draft-btn').click();
  await tick();
  assert.match(document.getElementById('draft-status').textContent, /Черновик сохранён/);

  assert.equal(document.getElementById('submit-btn').textContent.trim(), 'Отправить на проверку');
  document.getElementById('submit-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById('submit-overlay').hidden);
  await tick();

  assert.equal(document.getElementById('section-failures').hidden, false);
  assert.equal(app.window.Krashtest.getState().currentView, 'mine');
  const card = document.querySelector('#failures-grid .failure-card');
  assert.match(card.textContent, /На проверке/);
  assert.match(card.textContent, /Уронил очередь сообщений/);
  assert.ok(!card.textContent.includes('💰'), 'неуказанные деньги не рендерятся');
});

test('форма открывается без красных ошибок — даже после неудачного «Далее», Esc и старого черновика', async (t) => {
  const app = await createApp({
    storage: {
      'krashtest_draft_v2:guest': { title: 'Коротко', category: '', context: '', step: 1, savedAt: new Date().toISOString() },
    },
  });
  t.after(() => app.close());
  const { document, window } = app;
  const assertNoErrors = (label) => {
    assert.equal(document.querySelectorAll('#submit-form .is-invalid').length, 0, `${label}: нет красных рамок`);
    const visibleErrors = [...document.querySelectorAll('#submit-form .field-error')].filter((el) => !el.hidden);
    assert.equal(visibleErrors.length, 0, `${label}: нет текстов ошибок`);
    for (const el of document.querySelectorAll('#submit-form [aria-invalid]')) {
      assert.equal(el.getAttribute('aria-invalid'), 'false', `${label}: aria-invalid снят у #${el.id}`);
    }
  };

  // 1. Восстановленный неполный черновик не подсвечивается красным при открытии
  document.querySelector('.hero [data-open-submit]').click();
  await tick();
  assert.equal(document.getElementById('submit-overlay').hidden, false);
  assertNoErrors('открытие с черновиком');

  // 2. Очистили черновик → простой Tab мимо пустых полей не включает ошибки
  document.getElementById('draft-clear').click();
  await waitFor(() => !document.getElementById('confirm-overlay').hidden);
  document.getElementById('confirm-accept').click();
  await tick();
  assert.equal(document.getElementById('failure-title').value, '', 'черновик очищен');
  document.getElementById('failure-title').dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
  document.getElementById('failure-category').dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
  assertNoErrors('после focusout на пустых полях');

  // 3. Клик «Далее» на пустых полях честно показывает ошибки
  document.getElementById('form-next-btn').click();
  await tick();
  assert.ok(document.querySelectorAll('#submit-form .is-invalid').length >= 2, 'после явного «Далее» ошибки показываются');
  assert.equal(document.getElementById('error-failure-title').hidden, false);

  // 4. Закрыли крестиком → открыли снова: чисто
  document.getElementById('submit-close').click();
  await tick();
  document.querySelector('.hero [data-open-submit]').click();
  await tick();
  assertNoErrors('повторное открытие после закрытия крестиком');

  // 5. Снова нажали «Далее» → закрыли по Escape → открыли снова: чисто
  document.getElementById('form-next-btn').click();
  await tick();
  assert.ok(document.querySelectorAll('#submit-form .is-invalid').length >= 2);
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await tick();
  assert.equal(document.getElementById('submit-overlay').hidden, true);
  document.querySelector('.hero [data-open-submit]').click();
  await tick();
  assertNoErrors('повторное открытие после Escape');
  assert.equal(app.errors.length, 0);
});

test('гость заполняет форму → вход → черновик не теряется', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document } = app;

  document.querySelector('.hero [data-open-submit]').click();
  fill(document, 'failure-title', 'Удалил тестовый стенд вместе с тестами');
  fill(document, 'failure-category', 'work');
  fill(document, 'failure-context', 'Инженер по автоматизации, разбирал зависшие ночные прогоны.');
  document.getElementById('form-next-btn').click();
  fill(document, 'failure-decision', 'Запустил скрипт очистки без фильтра окружения.');
  fill(document, 'failure-outcome', 'Стенд поднимали заново полдня.');
  fill(document, 'failure-lesson', 'Очистка только по label окружения и dry-run по умолчанию.');

  document.getElementById('submit-form').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => !document.getElementById('auth-overlay').hidden);

  fill(document, 'auth-login', 'guest_writer');
  fill(document, 'auth-password', 'pass1234');
  document.getElementById('auth-register').click();
  await waitFor(() => app.window.Krashtest.getState().currentUser?.login === 'guest_writer');
  await tick();

  assert.equal(document.getElementById('submit-overlay').hidden, false);
  assert.equal(document.getElementById('failure-title').value, 'Удалил тестовый стенд вместе с тестами');
});

test('профиль: копирование логина, закрытые достижения, пустые заявки с действием и верификация', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, origin } = app;

  // До входа доступна регистрация/вход
  document.querySelector('.sidebar-link[data-section="profile"]').click();
  await tick();
  assert.equal(document.getElementById('profile-guest').hidden, false);
  document.getElementById('profile-login-btn').click();
  fill(document, 'auth-login', '8734627868');
  fill(document, 'auth-password', 'pass1234');
  document.getElementById('auth-register').click();
  await waitFor(() => !document.getElementById('profile-body').hidden);
  await tick(60);

  assert.equal(document.getElementById('profile-login').textContent, '8734627868');
  assert.ok(document.getElementById('profile-verified'), 'настройка верификации в профиле');
  assert.match(document.getElementById('achievements-hint').textContent, /Появится после первого/);
  assert.equal(document.querySelectorAll('.achievement.is-locked').length, 3);
  for (const id of ['profile-friends-own', 'friend-incoming', 'friend-login-input', 'friend-send-btn']) {
    assert.equal(document.getElementById(id), null, `в «Моём профиле» больше нет #${id}`);
  }
  document.querySelector('.sidebar-link[data-section="friends"]').click();
  await tick();
  assert.match(document.getElementById('friends-list').textContent, /ссылку на свой профиль/);
  assert.ok(document.querySelector('#friends-list [data-action="copy-profile-link"]'));

  document.getElementById('profile-copy-login').click();
  await tick();
  assert.equal(app.getCopied(), '8734627868', 'копируются только цифры логина');
  assert.equal(document.getElementById('profile-copy-feedback').textContent, 'Скопировано ✓');

  document.getElementById('profile-copy-link').click();
  await tick();
  assert.equal(app.getCopied(), `${origin}/u/8734627868`);
});

test('избранное (вкладка «Избранные»), жалоба и приватность анонимного автора', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window } = app;

  // Анонимный экспонат не раскрывает логин и профиль
  const anonRaw = window.Krashtest.normalizeFailure({
    id: 'x1', title: 'Тест', anonymous: true, is_anonymous: true,
    user_login: 'secret_login', author_name: 'Секретный Автор', status: 'approved',
  });
  assert.equal(anonRaw.userLogin, '');
  assert.equal(anonRaw.author, 'Анонимно');

  // В избранное → вкладка «⭐ Избранные»
  const savedTab = document.querySelector('.view-tab[data-view="saved"]');
  assert.match(savedTab.textContent, /⭐ Избранные/, 'вкладка называется «Избранные»');
  assert.match(document.querySelector('.sidebar-link[data-section="saved"]').textContent, /Избранное/);

  document.querySelector('.sidebar-link[data-section="saved"]').click();
  await tick();
  assert.equal(window.location.pathname, '/saved', 'избранное из меню ведёт на /saved');
  document.querySelector('.sidebar-link[data-section="failures"]').click();
  await tick();
  const bookmarkBtn = document.querySelector('#failures-grid [data-action="bookmark"]');
  assert.equal(bookmarkBtn.getAttribute('aria-label'), 'В избранное');
  bookmarkBtn.click();
  await tick();
  for (const id of ['saved-count', 'sidebar-saved-count', 'bottom-saved-count']) {
    assert.equal(document.getElementById(id), null, `цифрового счётчика #${id} нет`);
  }
  assert.equal(document.querySelector('#failures-grid [data-action="bookmark"]').textContent.trim(), '⭐');

  savedTab.click();
  await tick();
  assert.equal(document.querySelectorAll('#failures-grid .failure-card').length, 1);

  document.querySelector('#failures-grid [data-action="bookmark"]').click();
  await tick();
  assert.equal(document.querySelectorAll('#failures-grid .failure-card').length, 0);
  assert.match(document.getElementById('empty-title').textContent, /В избранном пока пусто/);

  // Жалоба через меню ⋯
  document.querySelector('.view-tab[data-view="all"]').click();
  await tick();
  document.querySelector('#failures-grid .failure-card').click();
  await waitFor(() => Boolean(document.querySelector('#modal-content [data-action="toggle-more"]')));
  document.querySelector('#modal-content [data-action="toggle-more"]').click();
  document.querySelector('#modal-content [data-action="report"]').click();
  await waitFor(() => !document.getElementById('report-overlay').hidden);
  fill(document, 'report-details', 'Проверьте фрагмент про заказчика');
  document.getElementById('report-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById('report-overlay').hidden);
  const reports = JSON.parse(window.localStorage.getItem('krashtest_reports_v1'));
  assert.equal(reports.length, 1);
  assert.equal(reports[0].reason, 'personal_data');
});

test('друзья: заявка по ссылке на профиль и принятие у второго аккаунта', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window, origin } = app;

  await registerUser(app, 'alice_dev');
  await clickLogout(document, 'profile-logout');

  await registerUser(app, 'bob_dev');
  document.querySelector('.sidebar-link[data-section="friends"]').click();
  await waitFor(() => !document.getElementById('friends-body').hidden);
  fill(document, 'friends-login-input', `${origin}/u/alice_dev`);
  document.getElementById('friends-send-btn').click();
  await waitFor(() => document.getElementById('friends-send-status').textContent.includes('отправлена'));

  await clickLogout(document, 'sidebar-logout');
  document.getElementById('auth-btn').click();
  fill(document, 'auth-login', 'alice_dev');
  fill(document, 'auth-password', 'secret1');
  document.getElementById('auth-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => window.Krashtest.getState().currentUser?.login === 'alice_dev');

  document.querySelector('.sidebar-link[data-section="friends"]').click();
  await tick();
  document.getElementById('friends-requests-btn').click();
  await waitFor(() => !document.getElementById('friends-requests-view').hidden && Boolean(document.querySelector('#friends-incoming-list [data-action="accept-friend"]')));
  document.querySelector('#friends-incoming-list [data-action="accept-friend"]').click();
  await waitFor(() => document.getElementById('friends-count').textContent === '1');
  document.querySelector('[data-action="back-to-friends"]').click();
  await tick();
  document.querySelector('.sidebar-link[data-section="profile"]').click();
  await waitFor(() => document.getElementById('profile-friends').textContent === '1');
});

test('мобильное меню и тултипы по тапу: блокировка скролла и закрытие по клику мимо', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window } = app;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });

  document.getElementById('menu-toggle').click();
  assert.equal(document.getElementById('menu-toggle').getAttribute('aria-expanded'), 'true');
  assert.equal(document.getElementById('sidebar-overlay').hidden, false);
  assert.equal(document.body.style.overflow, 'hidden');

  document.querySelector('.sidebar-link[data-section="failures"]').click();
  await tick();
  assert.equal(document.getElementById('menu-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(document.getElementById('sidebar-overlay').hidden, true);
  assert.equal(document.body.style.overflow, '');
  assert.equal(window.location.pathname, '/gallery', 'один тап по пункту меню сразу ведёт в /gallery');

  const tip = document.querySelector('#exhibit-day .hint-tip');
  tip.click();
  assert.equal(tip.classList.contains('is-open'), true);
  document.getElementById('gallery-title').click();
  assert.equal(tip.classList.contains('is-open'), false);
});

test('галерея фото открывается в лайтбоксе, листается стрелками и закрывается по Escape', async (t) => {
  const app = await createApp({ path: '/fail/local_demo_1' });
  t.after(() => app.close());
  const { document, window } = app;

  document.querySelector('#fail-page-body .detail-photos [data-index="0"]').click();
  await tick();
  assert.equal(document.getElementById('photo-lightbox').hidden, false);
  assert.equal(document.getElementById('lightbox-caption').textContent, '1 / 2');

  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.equal(document.getElementById('lightbox-caption').textContent, '2 / 2');

  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(document.getElementById('photo-lightbox').hidden, true);
  assert.equal(document.getElementById('section-fail').hidden, false, 'Escape закрывает только лайтбокс, а не страницу');
});

function mockCanvasCrop(window, { width = 640, height = 480, dataUrl = 'data:image/webp;base64,iVBORw0KGgo=' } = {}) {
  const drawCalls = [];
  window.createImageBitmap = async () => ({ width, height, close() {} });
  window.HTMLCanvasElement.prototype.getContext = () => ({
    drawImage: (...args) => { drawCalls.push(args); },
  });
  window.HTMLCanvasElement.prototype.toDataURL = () => dataUrl;
  window.HTMLCanvasElement.prototype.toBlob = (cb) => cb(new window.Blob(['webp'], { type: 'image/webp' }));
  return drawCalls;
}

function chooseAvatarFile(window, file) {
  const input = window.document.getElementById('avatar-file-input');
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

test('аватары: фильтрация небезопасных URL и неизвестных эмодзи', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { normalizeAvatarUrl, normalizeAvatarEmoji } = app.window.Krashtest;

  assert.equal(normalizeAvatarUrl('https://example.com/a.png'), 'https://example.com/a.png');
  assert.equal(normalizeAvatarUrl('data:image/webp;base64,iVBORw0KGgo='), 'data:image/webp;base64,iVBORw0KGgo=');
  assert.equal(normalizeAvatarUrl('javascript:alert(1)'), '');
  assert.equal(normalizeAvatarUrl('http://example.com/x.png'), '');
  assert.equal(normalizeAvatarUrl('data:image/svg+xml;base64,PHN2Zz4='), '');
  assert.equal(normalizeAvatarUrl(`data:image/png;base64,${'A'.repeat(230000)}`), '');
  assert.equal(normalizeAvatarEmoji('🦊'), '🦊');
  assert.equal(normalizeAvatarEmoji('<img src=x onerror=alert(1)>'), '');
  assert.equal(normalizeAvatarEmoji('💀💀'), '');
});

test('аватары: эмодзи, кроп фото 256×256, сохранение профиля, комментарии, анонимность и сброс', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window } = app;

  await registerUser(app, 'ava_user');
  document.getElementById('nav-profile-btn').click();
  await waitFor(() => !document.getElementById('profile-body').hidden);
  assert.equal(document.getElementById('profile-edit-avatar-btn').hidden, false);

  // 1. Эмодзи-аватар применяется сразу в профиле и шапке
  document.getElementById('profile-edit-avatar-btn').click();
  await waitFor(() => !document.getElementById('avatar-overlay').hidden);
  await tick(20);
  assert.equal(document.activeElement?.id, 'avatar-close', 'фокус уходит на кнопку закрытия, а не на скрытый file input');
  document.getElementById('avatar-close').click();
  document.getElementById('profile-avatar').click();
  await waitFor(() => !document.getElementById('avatar-overlay').hidden);
  assert.equal(document.querySelectorAll('#avatar-emoji-grid [data-emoji]').length, 12);
  assert.equal(document.getElementById('avatar-remove-btn').disabled, true);
  document.querySelector('#avatar-emoji-grid [data-emoji="🦊"]').click();
  await waitFor(() => document.querySelector('#nav-avatar .avatar-emoji')?.textContent === '🦊');
  assert.equal(document.querySelector('#profile-avatar .avatar-emoji').textContent, '🦊');
  assert.equal(document.querySelector('#avatar-emoji-grid [data-emoji="🦊"]').getAttribute('aria-pressed'), 'true');
  assert.equal(document.getElementById('avatar-remove-btn').disabled, false);
  document.getElementById('avatar-close').click();

  // 2. Карточка в «Моих провалах» показывает аватар
  document.querySelector('.hero [data-open-submit]').click();
  fill(document, 'failure-title', 'Проверка аватара на открытой истории');
  fill(document, 'failure-category', 'family');
  fill(document, 'failure-context', 'Инженер проверяет, как новый аватар отображается в музее.');
  document.getElementById('form-next-btn').click();
  fill(document, 'failure-decision', 'Выбрал лису и загрузил фото через центральный кроп.');
  fill(document, 'failure-outcome', 'Аватар появился во всех компонентах интерфейса.');
  fill(document, 'failure-lesson', 'Сначала единый рендер, потом частные случаи.');
  document.getElementById('submit-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById('submit-overlay').hidden);
  assert.equal(document.querySelector('#failures-grid .failure-card .mini-avatar .avatar-emoji')?.textContent, '🦊');

  // 3. Загрузка фото: центральный квадратный кроп 640×480 → 256×256
  document.getElementById('nav-profile-btn').click();
  await waitFor(() => document.getElementById('section-profile').hidden === false);
  document.getElementById('profile-edit-avatar-btn').click();
  await waitFor(() => !document.getElementById('avatar-overlay').hidden);

  const drawCalls = mockCanvasCrop(window, { width: 640, height: 480 });
  const dropEvent = new window.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(dropEvent, 'dataTransfer', {
    value: { files: [new window.File([new Uint8Array(2048)], 'me.png', { type: 'image/png' })] },
  });
  document.getElementById('avatar-dropzone').dispatchEvent(dropEvent);
  await waitFor(() => Boolean(document.querySelector('#nav-avatar img.avatar-img')));
  assert.deepEqual(drawCalls[0].slice(1), [80, 0, 480, 480, 0, 0, 256, 256], 'кроп по центру в квадрат 256×256');
  assert.match(document.querySelector('#nav-avatar img.avatar-img').getAttribute('src'), /^data:image\/webp;base64,/);
  assert.ok(document.getElementById('profile-avatar').classList.contains('has-image'));
  assert.equal(document.querySelectorAll('#avatar-emoji-grid .is-selected').length, 0);

  // Неподдерживаемый формат и слишком большой файл отклоняются без потери аватара
  chooseAvatarFile(window, new window.File(['plain'], 'note.txt', { type: 'text/plain' }));
  await waitFor(() => document.getElementById('avatar-status').classList.contains('is-error'));
  assert.match(document.getElementById('avatar-status').textContent, /PNG, JPG, WebP/);
  chooseAvatarFile(window, new window.File([new Uint8Array(8 * 1024 * 1024 + 1)], 'huge.png', { type: 'image/png' }));
  await waitFor(() => document.getElementById('avatar-status').textContent.includes('8 МБ'));
  assert.ok(document.querySelector('#nav-avatar img.avatar-img'), 'фото сохранилось после ошибок');
  document.getElementById('avatar-close').click();

  // 4. Сохранение карьерных полей профиля не затирает фото
  fill(document, 'profile-display-name', 'Ава Тестова');
  document.getElementById('profile-save').click();
  await waitFor(() => document.getElementById('profile-status').textContent.toLowerCase().includes('сохран'));
  assert.ok(document.querySelector('#profile-avatar img.avatar-img'));
  assert.ok(document.querySelector('#nav-avatar img.avatar-img'));

  // 5. Страница истории: фото у автора и обычного комментария, но НЕ у анонимного комментария
  document.querySelector('.sidebar-link[data-section="failures"]').click();
  await tick();
  document.querySelector('.view-tab[data-view="mine"]').click();
  await tick();
  const ownCard = [...document.querySelectorAll('#failures-grid .failure-card')]
    .find((el) => el.textContent.includes('Проверка аватара на открытой истории'));
  assert.ok(ownCard, 'своя карточка на вкладке «Мои провалы»');
  assert.ok(ownCard.querySelector('.mini-avatar img.avatar-img'), 'фото на карточке в музее');
  ownCard.click();
  await waitFor(() => !document.getElementById('modal-overlay').hidden);
  document.getElementById('modal-open-full').click();
  await waitFor(() => window.location.pathname.startsWith('/fail/'));
  await waitFor(() => Boolean(document.querySelector('#fail-page-body [data-comment-form]')));
  assert.ok(document.querySelector('#fail-page-body .author-card .avatar img.avatar-img'));

  const commentBox = document.querySelector('#fail-page-body [data-comment-input]');
  commentBox.value = 'Комментарий с моим фото';
  document.querySelector('#fail-page-body [data-comment-form]').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById('fail-page-body').textContent.includes('Комментарий с моим фото'));

  const anonToggle = document.querySelector('#fail-page-body [data-comment-anon]');
  anonToggle.checked = true;
  anonToggle.dispatchEvent(new window.Event('change', { bubbles: true }));
  const commentBox2 = document.querySelector('#fail-page-body [data-comment-input]');
  commentBox2.value = 'Анонимный комментарий без аватара';
  document.querySelector('#fail-page-body [data-comment-form]').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById('fail-page-body').textContent.includes('Анонимный комментарий без аватара'));

  const comments = [...document.querySelectorAll('#fail-page-body .comment-item')];
  const namedComment = comments.find((el) => el.textContent.includes('Комментарий с моим фото'));
  const anonComment = comments.find((el) => el.textContent.includes('Анонимный комментарий без аватара'));
  assert.ok(namedComment.querySelector('.comment-avatar img.avatar-img'));
  assert.equal(anonComment.querySelector('.comment-avatar img, .comment-avatar .avatar-emoji'), null);
  assert.equal(anonComment.querySelector('button.comment-avatar'), null, 'у анонима нет перехода в профиль');

  // 6. Ставим эмодзи 🐙 — другой локальный пользователь видит его в чужом профиле и заявке в друзья
  document.getElementById('nav-profile-btn').click();
  await waitFor(() => document.getElementById('section-profile').hidden === false);
  document.getElementById('profile-edit-avatar-btn').click();
  document.querySelector('#avatar-emoji-grid [data-emoji="🐙"]').click();
  await waitFor(() => document.querySelector('#nav-avatar .avatar-emoji')?.textContent === '🐙');
  await clickLogout(document, 'profile-logout');

  await registerUser(app, 'viewer_user');
  document.querySelector('.sidebar-link[data-section="friends"]').click();
  await waitFor(() => !document.getElementById('friends-body').hidden);
  fill(document, 'friends-login-input', 'ava_user');
  document.getElementById('friends-send-btn').click();
  await waitFor(() => document.getElementById('friends-send-status').textContent.includes('отправлена'));
  window.history.pushState({}, '', '/u/ava_user');
  window.dispatchEvent(new window.PopStateEvent('popstate'));
  await waitFor(() => document.getElementById('profile-login').textContent === 'ava_user');
  await tick(60);
  assert.equal(document.querySelector('#profile-avatar .avatar-emoji')?.textContent, '🐙');
  assert.equal(document.getElementById('profile-edit-avatar-btn').hidden, true);
  assert.equal(document.getElementById('profile-avatar-badge').hidden, true);
  assert.equal(document.getElementById('profile-avatar').disabled, true);

  // Возвращаемся за ava_user: заявка видна в «Друзьях», затем сброс аватара в профиле
  await clickLogout(document, 'sidebar-logout');
  document.getElementById('auth-btn').click();
  fill(document, 'auth-login', 'ava_user');
  fill(document, 'auth-password', 'secret1');
  document.getElementById('auth-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => window.Krashtest.getState().currentUser?.login === 'ava_user');
  await waitFor(() => document.querySelector('#nav-avatar .avatar-emoji')?.textContent === '🐙');
  document.querySelector('.sidebar-link[data-section="friends"]').click();
  await tick();
  document.getElementById('friends-requests-btn').click();
  await waitFor(() => !document.getElementById('friends-requests-view').hidden && Boolean(document.querySelector('#friends-incoming-list [data-action="accept-friend"]')));
  assert.equal(document.querySelector('#friends-incoming-list .mini-avatar').textContent.trim(), 'VU', 'инициалы у друга без аватара');
  document.querySelector('[data-action="back-to-friends"]').click();
  await tick();

  document.getElementById('nav-profile-btn').click();
  await waitFor(() => !document.getElementById('profile-body').hidden);
  document.getElementById('profile-edit-avatar-btn').click();
  document.getElementById('avatar-remove-btn').click();
  await waitFor(() => !document.querySelector('#nav-avatar .avatar-emoji'));
  assert.equal(document.getElementById('nav-avatar').textContent.trim(), 'АТ');
  assert.equal(document.getElementById('avatar-remove-btn').disabled, true);
  const storedUsers = JSON.parse(window.localStorage.getItem('anti_portfolio_local_users_v1'));
  assert.equal(storedUsers.ava_user.avatar_emoji, null);
  assert.equal(storedUsers.ava_user.avatar_url, null);
  assert.equal(app.errors.length, 0);
});

test('аватары: облачная синхронизация при отсутствующей колонке avatar_emoji и недоступном бакете', async (t) => {
  const patches = [];
  const storageUploads = [];
  let storageAvailable = false;
  const jsonResponse = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  });
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('/storage/v1/object/')) {
      storageUploads.push(u);
      return storageAvailable ? jsonResponse(200, { Key: u }) : jsonResponse(400, { message: 'Bucket not found' });
    }
    if (u.includes('/rest/v1/failures')) {
      return jsonResponse(200, [{
        id: 'remote_1', title: 'Удалённая история', category: 'work', status: 'approved',
        context: 'Контекст удалённой истории для рендера витрины.',
        decision: 'Решение', outcome: 'Итог', lesson: 'Урок', likes: 3,
        author: 'someone', user_login: 'someone', created_at: '2026-12-01T10:00:00Z',
      }]);
    }
    if (u.includes('/rest/v1/users') && String(opts.method || 'GET').toUpperCase() === 'PATCH') {
      const body = JSON.parse(opts.body);
      patches.push(body);
      if (Object.prototype.hasOwnProperty.call(body, 'avatar_emoji')) {
        return jsonResponse(400, { code: 'PGRST204', message: "Could not find the 'avatar_emoji' column of 'users' in the schema cache" });
      }
      return jsonResponse(200, []);
    }
    return jsonResponse(200, []);
  };

  const app = await createApp({
    storage: {
      anti_portfolio_user_v1: { id: '42', login: 'cloud_user', balance: 100, created_at: '2026-12-01T00:00:00Z' },
    },
    fetchImpl,
  });
  t.after(() => app.close());
  const { document, window } = app;
  await waitFor(() => window.Krashtest.getState().remoteOnline === true);

  // 1. Эмодзи: повторный PATCH без avatar_emoji сохраняет avatar_url = null
  document.getElementById('nav-profile-btn').click();
  await waitFor(() => !document.getElementById('profile-body').hidden && document.getElementById('profile-login').textContent === 'cloud_user');
  document.getElementById('profile-edit-avatar-btn').click();
  document.querySelector('#avatar-emoji-grid [data-emoji="🤖"]').click();
  await waitFor(() => patches.length >= 2);
  assert.equal(Object.prototype.hasOwnProperty.call(patches[0], 'avatar_emoji'), true);
  assert.equal(Object.prototype.hasOwnProperty.call(patches[1], 'avatar_emoji'), false);
  assert.equal(patches[1].avatar_url, null);

  // 2. Фото без доступного Storage: компактный data URL уходит в avatar_url
  patches.length = 0;
  mockCanvasCrop(window);
  chooseAvatarFile(window, new window.File([new Uint8Array(1024)], 'photo.jpg', { type: 'image/jpeg' }));
  await waitFor(() => patches.length >= 2 && document.getElementById('avatar-status').textContent.includes('Аватар сохранён'));
  assert.equal(storageUploads.length, 2, 'пробует бакеты avatars и failure-photos');
  assert.match(patches.at(-1).avatar_url, /^data:image\/webp;base64,/);
  assert.equal(Object.prototype.hasOwnProperty.call(patches.at(-1), 'avatar_emoji'), false);

  // 3. Когда бакет доступен — в профиль пишется публичная Storage-ссылка
  patches.length = 0;
  storageUploads.length = 0;
  storageAvailable = true;
  chooseAvatarFile(window, new window.File([new Uint8Array(1024)], 'photo2.jpg', { type: 'image/jpeg' }));
  await waitFor(() => patches.length >= 2 && patches.at(-1).avatar_url?.startsWith('https://'));
  assert.equal(storageUploads.length, 1, 'первый же бакет avatars принял файл');
  assert.match(patches.at(-1).avatar_url, /\/storage\/v1\/object\/public\/avatars\/42\/.+\.webp$/);
  assert.equal(document.querySelector('#nav-avatar img.avatar-img').getAttribute('src'), patches.at(-1).avatar_url);
  assert.equal(app.errors.length, 0);
});

test('Telegram UX на ПК: двухпанельный музей, чат-комментарии с Enter, мгновенный лайк и хоткеи поиска', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window } = app;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
  window.matchMedia = (q) => ({ matches: q.includes('fine'), addEventListener() {}, removeEventListener() {} });
  await registerUser(app, 'tg_reader');

  document.querySelector('.sidebar-link[data-section="failures"]').click();
  await tick();
  const cards = [...document.querySelectorAll('#failures-grid .failure-card[data-card-id]')];
  assert.ok(cards.length >= 2, 'в музее есть хотя бы две истории');

  // 1. Открытие истории справа без блокировки прокрутки списка
  cards[0].click();
  await waitFor(() => !document.getElementById('modal-overlay').hidden);
  const firstId = cards[0].dataset.cardId;
  assert.equal(document.body.classList.contains('tg-split'), true, 'включён двухпанельный режим');
  assert.equal(document.body.style.overflow, '', 'прокрутка списка не заблокирована');
  assert.equal(cards[0].classList.contains('is-current'), true, 'выбранная карточка подсвечена');
  assert.equal(document.getElementById('detail-head-caption').textContent.length > 0, true);

  // 2. Клик по другой карточке меняет историю в правой колонке, не закрывая панель
  const otherCard = document.querySelector(`#failures-grid .failure-card[data-card-id]:not([data-card-id="${firstId}"])`);
  otherCard.click();
  await waitFor(() => app.window.Krashtest.getState().activeDetailId === otherCard.dataset.cardId);
  assert.equal(document.body.classList.contains('tg-split'), true);
  assert.equal(otherCard.classList.contains('is-current'), true);

  // 3. Чат-ввод: кнопка активируется уже от 1 символа, Enter отправляет, поле очищается
  await waitFor(() => Boolean(document.querySelector('#modal-content [data-comment-input]')));
  const box = document.getElementById('detail-modal-box');
  box.scrollTop = 240;
  const textarea = document.querySelector('#modal-content [data-comment-input]');
  assert.equal(textarea.getAttribute('placeholder'), null, 'в поле ввода нет текста-подсказки');
  assert.ok(textarea.closest('label'), 'у поля комментария есть внешняя подпись');
  const sendBtn = document.querySelector('#modal-content [data-comment-send]');
  assert.equal(sendBtn.disabled, true);
  textarea.value = 'Супер разбор!';
  textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(sendBtn.disabled, false);
  textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await waitFor(() => Boolean([...document.querySelectorAll('#modal-content .comment-bubble')].find((b) => b.textContent.includes('Супер разбор!'))));
  assert.equal(box.scrollTop, 240, 'прокрутка чтения не сбросилась после отправки');
  const balanceAfterComment = window.Krashtest.getState().currentUser.balance;
  assert.equal(balanceAfterComment, 100, 'комментарий бесплатный');

  // 4. Мгновенный лайк комментария без перерисовки истории
  const draftTextarea = document.querySelector('#modal-content [data-comment-input]');
  draftTextarea.value = 'Черновик';
  const likeBtn = [...document.querySelectorAll('#modal-content [data-action="like-comment"]')].at(-1);
  likeBtn.click();
  await tick();
  assert.equal(document.querySelector('#modal-content [data-comment-input]').value, 'Черновик', 'черновик ввода сохранился');
  assert.equal(box.scrollTop, 240, 'прокрутка сохранилась при лайке');

  // 5. Закрытие по Esc снимает двухпанельный режим
  document.activeElement?.blur?.();
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await tick();
  assert.equal(document.getElementById('modal-overlay').hidden, true);
  assert.equal(document.body.classList.contains('tg-split'), false);

  // 6. «/» и Ctrl+K фокусируют поиск, Esc очищает запрос и фильтр
  document.querySelector('.sidebar-link[data-section="home"]').click();
  await tick();
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
  await tick();
  assert.equal(window.Krashtest.getState().currentSection, 'failures');
  assert.equal(document.activeElement.id, 'museum-search');
  const search = document.getElementById('museum-search');
  search.value = 'несуществующий_запрос_xyz';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  await tick(220);
  assert.equal(document.getElementById('empty-search').hidden, false);
  search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await tick(220);
  assert.equal(search.value, '');
  assert.ok(document.querySelectorAll('#failures-grid .failure-card').length >= 2, 'Esc вернул все карточки');
  assert.equal(app.errors.length, 0);
});

test('Telegram UX на телефоне: нижние вкладки, FAB только на главной и в провалах, Ctrl+Enter в чате', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window } = app;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
  window.matchMedia = (q) => ({ matches: q.includes('coarse'), addEventListener() {}, removeEventListener() {} });

  const fab = document.getElementById('mobile-fab');
  const activeTab = () => document.querySelector('#bottom-nav .bottom-nav-item.active')?.dataset.bottomNav;
  assert.equal(fab.hidden, false, 'на главной видна круглая кнопка ＋');
  assert.equal(activeTab(), 'home');

  document.querySelector('[data-bottom-nav="failures"]').click();
  await tick();
  assert.equal(activeTab(), 'failures');
  assert.equal(fab.hidden, false, 'в музее провалов видна кнопка ＋');

  // Клик по карточке на телефоне открывает полноэкранное чтение без режима tg-split
  document.querySelector('#failures-grid .failure-card[data-card-id]').click();
  await tick();
  assert.equal(document.body.classList.contains('tg-split'), false);
  assert.equal(document.getElementById('modal-overlay').hidden, false);
  document.getElementById('modal-back-btn').click();
  await tick();
  assert.equal(document.getElementById('modal-overlay').hidden, true);
  assert.equal(window.Krashtest.getState().currentSection, 'failures', '«Назад» закрыл историю, а не покинул музей');

  // FAB открывает чистую форму без красных ошибок
  fab.click();
  await tick();
  assert.equal(document.getElementById('submit-overlay').hidden, false);
  assert.equal(document.querySelectorAll('#submit-form .is-invalid, #submit-form .field-error:not([hidden])').length, 0);
  document.getElementById('submit-close').click();
  await tick();
  if (!document.getElementById('confirm-overlay').hidden) document.getElementById('confirm-accept').click();
  await tick();

  // Избранное: FAB скрыт, счётчик синхронизирован
  document.querySelector('[data-bottom-nav="saved"]').click();
  await tick();
  assert.equal(window.Krashtest.getState().currentView, 'saved');
  assert.equal(activeTab(), 'saved');
  assert.equal(fab.hidden, true, 'в избранном нет FAB добавления');
  document.querySelector('[data-bottom-nav="failures"]').click();
  await tick();
  document.querySelector('#failures-grid [data-action="bookmark"]').click();
  await tick();
  assert.equal(document.getElementById('bottom-saved-count'), null);
  assert.equal(document.getElementById('sidebar-saved-count'), null);
  document.querySelector('[data-bottom-nav="saved"]').click();
  await tick();
  assert.equal(document.querySelectorAll('#failures-grid .failure-card').length, 1, 'история сохранилась в избранное без цифровых бейджей');

  // Профиль: FAB скрыт, активна вкладка «Профиль»
  document.querySelector('[data-bottom-nav="profile"]').click();
  await tick();
  assert.equal(activeTab(), 'profile');
  assert.equal(fab.hidden, true, 'в профиле нет FAB');

  // Меню «Ещё» открывает и закрывает боковую панель
  document.querySelector('[data-bottom-nav="menu"]').click();
  await tick();
  assert.equal(document.getElementById('sidebar').classList.contains('open'), true);
  assert.equal(document.querySelector('[data-bottom-nav="menu"]').getAttribute('aria-expanded'), 'true');
  document.querySelector('[data-bottom-nav="menu"]').click();
  await tick();
  assert.equal(document.getElementById('sidebar').classList.contains('open'), false);

  // На телефоне Enter — перенос строки, а Ctrl+Enter отправляет комментарий
  await registerUser(app, 'mobile_user');
  document.querySelector('[data-bottom-nav="failures"]').click();
  await tick();
  document.querySelector('#failures-grid .failure-card[data-card-id]').click();
  await waitFor(() => Boolean(document.querySelector('#modal-content [data-comment-input]')));
  const textarea = document.querySelector('#modal-content [data-comment-input]');
  textarea.value = 'Первая строка';
  textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
  const enterEv = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  textarea.dispatchEvent(enterEv);
  assert.equal(enterEv.defaultPrevented, false, 'обычный Enter на телефоне оставляет перенос строки');
  textarea.value = 'Ответ с телефона';
  textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
  textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById('modal-content').textContent.includes('Ответ с телефона'));
  assert.ok(document.querySelector('#bottom-nav-avatar'), 'мини-аватар в нижней панели синхронизирован');
  assert.equal(app.errors.length, 0);
});

test('вкладка «Друзья» под профилем: заявки, бейдж, недавние фото без анонимных историй и переход из лайтбокса', async (t) => {
  const svg = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCI+PC9zdmc+';
  const app = await createApp({
    storage: {
      anti_portfolio_local_failures_v1: [
        {
          id: 'local_friend_pub_1', title: 'Фото с демо', category: 'work', status: 'approved',
          context: 'Показал экран заказчику раньше времени', decision: 'Открыл демо-стенд', outcome: 'Увидели черновик', lesson: 'Проверять стенд',
          user_login: 'photo_author', author: 'photo_author', anonymous: false,
          photos: [svg], created_at: new Date().toISOString(),
        },
        {
          id: 'local_friend_anon_1', title: 'Тайное фото', category: 'chaos', status: 'approved',
          context: 'Секретная история', decision: 'Скрылся', outcome: 'Никто не узнал', lesson: 'Тишина',
          user_login: 'photo_author', author: 'photo_author', anonymous: true,
          photos: [svg], created_at: new Date().toISOString(),
        },
      ],
    },
  });
  t.after(() => app.close());
  const { document, window } = app;

  // Автор регистрируется и выходит
  await registerUser(app, 'photo_author');
  await clickLogout(document, 'profile-logout');

  // Зритель отправляет заявку прямо со вкладки «Друзья»
  await registerUser(app, 'viewer_user');
  document.querySelector('.sidebar-link[data-section="friends"]').click();
  await waitFor(() => !document.getElementById('section-friends').hidden);
  assert.equal(window.location.pathname, '/friends');
  assert.equal(document.getElementById('mobile-fab').hidden, true, 'на странице друзей нет FAB');
  assert.equal(document.getElementById('nav-add-btn').hidden, true, 'в шапке нет «Добавить провал»');
  assert.equal(document.getElementById('friends-count').textContent, '0');
  assert.equal(document.querySelector('[data-action="focus-add-friend"], [data-action="open-own-profile"]'), null, 'старых кнопок в шапке нет');

  // Подстраница «Входящие заявки» внутри «Друзей»: без модалки и без отдельного пункта слева
  const sidebarLinksCount = document.querySelectorAll('.sidebar-link[data-section]').length;
  document.getElementById('friends-requests-btn').click();
  await tick();
  assert.equal(document.getElementById('friends-main-view').hidden, true);
  assert.equal(document.getElementById('friends-requests-view').hidden, false);
  assert.equal(window.location.pathname, '/friends/requests');
  assert.equal(document.querySelector('.sidebar-link[data-section="friends"]').classList.contains('active'), true, 'в левом меню активна «Друзья»');
  assert.equal(document.querySelectorAll('.sidebar-link[data-section]').length, sidebarLinksCount, 'новых пунктов в меню нет');
  assert.match(document.getElementById('friends-incoming-list').textContent, /Новых заявок нет/);
  assert.equal(document.querySelector('#friends-incoming-list [data-action="copy-profile-link"]'), null, 'в пустых заявках нет кнопки «Скопировать ссылку на профиль»');
  document.querySelector('[data-action="back-to-friends"]').click();
  await tick();
  assert.equal(document.getElementById('friends-requests-view').hidden, true);
  assert.equal(document.getElementById('friends-main-view').hidden, false);
  assert.equal(window.location.pathname, '/friends');

  fill(document, 'friends-login-input', 'photo_author');
  document.getElementById('friends-send-btn').click();
  await waitFor(() => document.getElementById('friends-send-status').textContent.includes('отправлена'));
  assert.match(document.getElementById('friends-outgoing-list').textContent, /photo_author/);

  // Отправленная заявка видна на странице заявок и её можно отменить, затем отправить снова
  document.getElementById('friends-requests-btn').click();
  await waitFor(() => !document.getElementById('friends-outgoing-panel').hidden && Boolean(document.querySelector('#friends-outgoing-page-list [data-action="withdraw-friend"]')));
  document.querySelector('#friends-outgoing-page-list [data-action="withdraw-friend"]').click();
  await waitFor(() => document.getElementById('friends-outgoing-panel').hidden);
  document.querySelector('[data-action="back-to-friends"]').click();
  await tick();
  fill(document, 'friends-login-input', 'photo_author');
  document.getElementById('friends-send-btn').click();
  await waitFor(() => /photo_author/.test(document.getElementById('friends-outgoing-list').textContent));

  // Автор видит бейдж заявки в меню и принимает на странице «Друзья»
  await clickLogout(document, 'sidebar-logout');
  document.getElementById('auth-btn').click();
  fill(document, 'auth-login', 'photo_author');
  fill(document, 'auth-password', 'secret1');
  document.getElementById('auth-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => window.Krashtest.getState().currentUser?.login === 'photo_author');
  document.querySelector('.sidebar-link[data-section="friends"]').click();
  await tick();
  assert.equal(document.getElementById('sidebar-friends-badge').hidden, false);
  assert.equal(document.getElementById('sidebar-friends-badge').textContent, '1');
  assert.equal(document.getElementById('friends-requests-btn-count').textContent, '1');
  document.getElementById('friends-requests-btn').click();
  await waitFor(() => !document.getElementById('friends-requests-view').hidden && Boolean(document.querySelector('#friends-incoming-list [data-action="accept-friend"]')));
  assert.equal(window.location.pathname, '/friends/requests');
  document.querySelector('#friends-incoming-list [data-action="accept-friend"]').click();
  await waitFor(() => document.getElementById('friends-count').textContent === '1');
  assert.equal(document.getElementById('sidebar-friends-badge').hidden, true, 'бейдж в меню погас после принятия');
  assert.equal(document.getElementById('friends-requests-btn-count').hidden, true, 'бейдж на кнопке погас');
  assert.match(document.getElementById('friends-incoming-list').textContent, /Новых заявок нет/, 'страница заявок обновилась на месте');
  document.querySelector('[data-action="back-to-friends"]').click();
  await tick();
  assert.equal(document.getElementById('friends-requests-view').hidden, true);
  assert.equal(document.querySelectorAll('#friends-list .friend-row').length, 1, 'друг появился в списке');

  // Зритель заходит в «Друзья» по клику на статистику в профиле и видит свежее фото
  await clickLogout(document, 'sidebar-logout');
  document.getElementById('auth-btn').click();
  fill(document, 'auth-login', 'viewer_user');
  fill(document, 'auth-password', 'secret1');
  document.getElementById('auth-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => window.Krashtest.getState().currentUser?.login === 'viewer_user');

  document.querySelector('.sidebar-link[data-section="profile"]').click();
  await waitFor(() => document.getElementById('profile-friends').textContent === '1');
  document.querySelector('[data-action="open-friends"]').click();
  await waitFor(() => !document.getElementById('section-friends').hidden && document.getElementById('friends-count').textContent === '1');

  assert.ok(document.querySelector('#friends-list [data-friend-login="photo_author"]'));
  const tiles = document.querySelectorAll('#friends-feed .friend-photo-tile');
  assert.equal(tiles.length, 1, 'в ленте только публичное фото друга, анонимная история скрыта');
  assert.match(tiles[0].textContent, /photo_author/);

  // Клик по фото → лайтбокс с автором и переходом к полному разбору
  tiles[0].click();
  await tick();
  assert.equal(document.getElementById('photo-lightbox').hidden, false);
  assert.match(document.getElementById('lightbox-meta').textContent, /photo_author/);
  assert.equal(document.getElementById('lightbox-open-story').hidden, false);
  document.getElementById('lightbox-open-story').click();
  await waitFor(() => window.location.pathname === '/fail/local_friend_pub_1');
  assert.equal(document.getElementById('photo-lightbox').hidden, true);

  // Возвращаемся в друзья: переключателя «Фото / Истории» нет, сразу сетка фото
  document.querySelector('.sidebar-link[data-section="friends"]').click();
  await tick();
  assert.equal(document.querySelector('[data-friends-feed]'), null, 'кнопки «Фото» и «Истории» удалены');
  assert.equal(document.querySelectorAll('#friends-feed .friend-photo-tile').length, 1);
  assert.equal(app.errors.length, 0);
});

test('прямой заход на /friends для гостя и публикация истории с односимвольными полями', async (t) => {
  const app = await createApp({ path: '/friends' });
  t.after(() => app.close());
  const { document, window } = app;

  await waitFor(() => !document.getElementById('section-friends').hidden);
  assert.equal(document.getElementById('friends-guest').hidden, false, 'гость видит приглашение войти');
  assert.equal(document.getElementById('friends-body').hidden, true);

  const reqApp = await createApp({ path: '/friends/requests' });
  t.after(() => reqApp.close());
  await waitFor(() => !reqApp.document.getElementById('section-friends').hidden);
  assert.equal(reqApp.document.getElementById('friends-guest').hidden, false, 'гость на /friends/requests видит приглашение войти');
  assert.equal(reqApp.errors.length, 0);

  document.getElementById('friends-login-btn').click();
  await tick();
  fill(document, 'auth-login', 'short_writer');
  fill(document, 'auth-password', 'secret1');
  document.getElementById('auth-register').click();
  await waitFor(() => window.Krashtest.getState().currentUser?.login === 'short_writer');
  await waitFor(() => !document.getElementById('friends-body').hidden && document.getElementById('friends-guest').hidden);

  // Короткие ответы любой длины (даже по 1–2 символа) принимаются без красных ошибок
  document.querySelector('.sidebar-link[data-section="home"]').click();
  await tick();
  document.querySelector('.hero [data-open-submit]').click();
  await tick();
  fill(document, 'failure-title', 'Я');
  fill(document, 'failure-category', 'love');
  fill(document, 'failure-context', 'я их унизил');
  document.getElementById('form-next-btn').click();
  await tick();
  assert.equal(document.getElementById('form-step-2').hidden, false);
  assert.equal(document.querySelectorAll('#submit-form .is-invalid').length, 0);

  fill(document, 'failure-decision', 'Да');
  fill(document, 'failure-outcome', 'Упс');
  fill(document, 'failure-lesson', 'Не надо');
  document.getElementById('submit-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById('submit-overlay').hidden);
  assert.equal(window.Krashtest.getState().currentView, 'mine');
  assert.match(document.querySelector('#failures-grid .failure-card').textContent, /На проверке/);
  assert.equal(app.errors.length, 0);
});

test('везде нет лимитов символов: 5000 знаков в истории, 2500 в комментарии, 600 в био, логин и пароль от 1 символа', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window } = app;

  // 1. Регистрация с односимвольными логином и паролем
  document.getElementById('auth-btn').click();
  await tick();
  fill(document, 'auth-login', 'x');
  fill(document, 'auth-password', '1');
  document.getElementById('auth-register').click();
  await waitFor(() => window.Krashtest.getState().currentUser?.login === 'x');

  // 2. История длиной 5000+ символов не обрезается ни в поле, ни при сохранении
  const longText = 'Очень подробный разбор ситуации без ограничений длины. '.repeat(110); // > 5000 символов
  document.querySelector('.hero [data-open-submit]').click();
  await tick();
  fill(document, 'failure-title', 'Д'.repeat(400));
  assert.equal(document.getElementById('failure-title').value.length, 400, 'название длиннее 120 символов не обрезано');
  fill(document, 'failure-category', 'work');
  fill(document, 'failure-context', longText);
  assert.equal(document.getElementById('failure-context').value.length, longText.length);
  assert.equal(document.querySelector('[data-counter-for="failure-context"]').textContent.includes('/'), false, 'нет знаменателя лимита');
  document.getElementById('form-next-btn').click();
  await tick();
  assert.equal(document.getElementById('form-step-2').hidden, false);
  fill(document, 'failure-decision', longText);
  fill(document, 'failure-outcome', 'Итог');
  fill(document, 'failure-lesson', 'Урок');
  document.getElementById('submit-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById('submit-overlay').hidden);
  const savedList = JSON.parse(window.localStorage.getItem('anti_portfolio_local_failures_v1'));
  const mine = savedList.find((f) => f.user_login === 'x');
  assert.equal(mine.context.length, longText.trim().length, 'контекст сохранён целиком');
  assert.equal(mine.decision.length, longText.trim().length, 'решение сохранено целиком');
  assert.equal(mine.title.length, 400, 'длинное название сохранено целиком');

  // 3. Био профиля длиннее 200 символов сохраняется полностью
  document.querySelector('.sidebar-link[data-section="profile"]').click();
  await waitFor(() => !document.getElementById('profile-body').hidden);
  const longBio = 'О себе подробно. '.repeat(50); // 800 символов
  fill(document, 'profile-bio', longBio);
  fill(document, 'profile-display-name', 'И'.repeat(90));
  document.getElementById('profile-save').click();
  await waitFor(() => /Сохранено|сохранён/.test(document.getElementById('profile-status').textContent));
  assert.equal(document.getElementById('profile-title').textContent.length, 90);
  assert.equal(document.getElementById('profile-bio').value.length, longBio.trim().length);
  const storedUsers = JSON.parse(window.localStorage.getItem('anti_portfolio_local_users_v1'));
  assert.equal(storedUsers.x.bio.length, longBio.trim().length, 'био в 800 символов сохранилось без обрезки до 200');

  // 4. Комментарий из 1 символа отправляется, а комментарий на 2500 символов не режется
  document.querySelector('.sidebar-link[data-section="failures"]').click();
  await tick();
  document.querySelector('.view-tab[data-view="all"]').click();
  await tick();
  document.querySelector('#failures-grid .failure-card[data-card-id]').click();
  await waitFor(() => Boolean(document.querySelector('#modal-content [data-comment-input]')));
  const ta = document.querySelector('#modal-content [data-comment-input]');
  ta.value = '+';
  ta.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(document.querySelector('#modal-content [data-comment-send]').disabled, false, 'один символ активирует отправку');
  ta.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
  await waitFor(() => Boolean([...document.querySelectorAll('#modal-content .comment-text')].some((el) => el.textContent === '+')));

  const longComment = 'Комментарий без потолка! '.repeat(110); // 2750 символов
  const ta2 = document.querySelector('#modal-content [data-comment-input]');
  ta2.value = longComment;
  ta2.dispatchEvent(new window.Event('input', { bubbles: true }));
  document.querySelector('#modal-content [data-comment-form]').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => Boolean([...document.querySelectorAll('#modal-content .comment-text')].some((el) => el.textContent.length === longComment.trim().length)));
  assert.equal(app.errors.length, 0);
});

test('выход из аккаунта спрашивает подтверждение: «Остаться» и Esc не выходят, «Да, выйти» — выходит', async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  const { document, window } = app;
  await registerUser(app, 'stay_user');

  // 1. Клик «Выйти» в профиле → окно подтверждения, аккаунт пока на месте
  document.getElementById('profile-logout').click();
  await waitFor(() => !document.getElementById('confirm-overlay').hidden);
  assert.match(document.getElementById('confirm-title').textContent, /Выйти из аккаунта/);
  assert.equal(document.getElementById('confirm-accept').textContent, 'Да, выйти');
  assert.equal(document.getElementById('confirm-cancel').textContent, 'Остаться');
  assert.equal(window.Krashtest.getState().currentUser?.login, 'stay_user', 'до подтверждения пользователь всё ещё в аккаунте');

  // 2. «Остаться» закрывает окно и оставляет в аккаунте
  document.getElementById('confirm-cancel').click();
  await tick();
  assert.equal(document.getElementById('confirm-overlay').hidden, true);
  assert.equal(window.Krashtest.getState().currentUser?.login, 'stay_user');

  // 3. Из бокового меню «Выйти из аккаунта» → Esc отменяет выход
  document.getElementById('sidebar-logout').click();
  await waitFor(() => !document.getElementById('confirm-overlay').hidden);
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await tick();
  assert.equal(document.getElementById('confirm-overlay').hidden, true);
  assert.equal(window.Krashtest.getState().currentUser?.login, 'stay_user');

  // 4. «Да, выйти» действительно выходит
  document.getElementById('sidebar-logout').click();
  await waitFor(() => !document.getElementById('confirm-overlay').hidden);
  document.getElementById('confirm-accept').click();
  await waitFor(() => window.Krashtest.getState().currentUser === null);
  assert.equal(document.getElementById('sidebar-logout').hidden, true);
  assert.equal(app.errors.length, 0);
});
