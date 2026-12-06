import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import * as cssom from 'rrweb-cssom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

for (const file of ['index.html', 'rules.html']) {
  test(`${file}: уникальные id, валидные label/ARIA-связи и отсутствие ссылок-заглушек`, async () => {
    const html = await readFile(path.join(ROOT, file), 'utf8');
    const dom = new JSDOM(html);
    const { document } = dom.window;

    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
    assert.deepEqual(duplicates, [], `дублирующиеся id в ${file}`);
    const idSet = new Set(ids);

    for (const label of document.querySelectorAll('label[for]')) {
      assert.ok(idSet.has(label.getAttribute('for')), `label for="${label.getAttribute('for')}" без поля`);
    }
    for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
      for (const el of document.querySelectorAll(`[${attr}]`)) {
        for (const ref of el.getAttribute(attr).split(/\s+/).filter(Boolean)) {
          assert.ok(idSet.has(ref), `${attr}="${ref}" у <${el.tagName.toLowerCase()}> указывает на несуществующий id`);
        }
      }
    }
    for (const a of document.querySelectorAll('a[href="#"]')) {
      assert.fail(`пустая ссылка href="#" в ${file}: ${a.outerHTML}`);
    }
    for (const dead of ['data-modal="press"', 'data-modal="careers"', 'data-modal="support"', 'data-modal="manifesto"', 'data-modal="recruiters"', 'data-modal="telegram"']) {
      assert.ok(!html.includes(dead), `мёртвая ссылка ${dead} должна быть скрыта`);
    }
    if (file === 'rules.html') {
      assert.ok(!html.includes('Добавить провал') && !html.includes('/#submit'), 'на странице правил нет CTA добавления провала');
    }
    if (file === 'index.html') {
      const formHtml = document.getElementById('submit-form').outerHTML;
      assert.ok(!/money_range|nonmaterial|loss-box|range-pill|failure-cost|Цена провала/.test(formHtml), 'из формы полностью убран блок цены и потерь');
      assert.ok(!/stat-cost|Оценённых потерь|class="card-costs"|class="cost-pill|class="cost-grid"/.test(html), 'в разметке нет счётчика потерь и плашек цены');
    }
    for (const field of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
      assert.fail(`в ${file} у #${field.id} не должно быть текста-подсказки внутри поля`);
    }
    if (file === 'index.html') {
      const textFields = document.querySelectorAll('input:not([type="file"]):not([type="radio"]):not([type="checkbox"]):not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea');
      for (const field of textFields) {
        const hasVisibleLabel = field.closest('label') || (field.id && document.querySelector(`label[for="${field.id}"]:not(.sr-only)`));
        assert.ok(hasVisibleLabel, `у поля #${field.id} должна быть видимая подпись снаружи, а не placeholder внутри`);
        assert.equal(field.textContent, '', `textarea #${field.id} должна быть пустой`);
      }
    }
    dom.window.close();
  });
}

test('style.css парсится без синтаксических ошибок и содержит мобильные правила модалок', async () => {
  const css = await readFile(path.join(ROOT, 'style.css'), 'utf8');
  const sheet = cssom.parse(css);
  assert.ok(sheet.cssRules.length > 100, 'стили распознаны');
  const openBraces = (css.match(/\{/g) || []).length;
  const closeBraces = (css.match(/\}/g) || []).length;
  assert.equal(openBraces, closeBraces, 'фигурные скобки сбалансированы');
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /100dvh/);
  assert.match(css, /\[hidden\] \{ display: none !important; \}/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /input\[type="number"\][^{]*\{[^}]*appearance:\s*textfield/, 'у числовых полей отключён нативный вид со стрелками');
  assert.match(css, /::-webkit-inner-spin-button[^{]*\{[^}]*-webkit-appearance:\s*none/, 'белые стрелочки спиннера скрыты в WebKit');
});

test('клиентский код не обращается к localhost/127.0.0.1 из браузера', async () => {
  const js = await readFile(path.join(ROOT, 'script.js'), 'utf8');
  const html = await readFile(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!/https?:\/\/(localhost|127\.0\.0\.1)/.test(js));
  assert.ok(!/https?:\/\/(localhost|127\.0\.0\.1)/.test(html));
  assert.ok(!/placeholder\s*=|\.placeholder\s*=|setAttribute\(['"]placeholder/i.test(js), 'JS не должен вставлять текст-подсказку внутрь полей ввода');
  assert.ok(!/сколько это стоило/i.test(js), 'в мета-описании по умолчанию нет цены провала');
});

test('версии кэша синхронны (v1.3.10) и нигде нет лимитов символов', async () => {
  const index = await readFile(path.join(ROOT, 'index.html'), 'utf8');
  const rules = await readFile(path.join(ROOT, 'rules.html'), 'utf8');
  const js = await readFile(path.join(ROOT, 'script.js'), 'utf8');
  const sql = await readFile(path.join(ROOT, 'supabase/migrations/20261205_ux_upgrade.sql'), 'utf8');
  assert.match(index, /style\.css\?v=1\.3\.10/);
  assert.match(index, /script\.js\?v=1\.3\.10/);
  assert.match(rules, /style\.css\?v=1\.3\.10/);
  for (const [name, src] of [['index.html', index], ['rules.html', rules], ['script.js', js]]) {
    assert.ok(!/\b(?:maxlength|minlength)\s*=|\bmaxLength\b|\bminLength\b/i.test(src), `в ${name} нет лимитов длины полей`);
  }
  assert.ok(!/минимум \d+ символов|не короче \d+|от \d+ символов/i.test(index + js), 'нет требований минимальной длины в текстах');
  assert.ok(!/char_length\([^)]*\)\s*<=/i.test(sql), 'в RLS-политиках нет верхних лимитов char_length');
  assert.ok(!/id="(?:saved-count|sidebar-saved-count|bottom-saved-count)"/.test(index), 'у избранного нет цифровых счётчиков');
  const profileSection = index.match(/<div id="section-profile"[\s\S]*?<div id="section-friends"/)[0];
  assert.ok(!/Добавить друга|Входящие заявки/.test(profileSection), 'в «Моём профиле» нет блоков «Добавить друга» и «Входящие заявки»');
  assert.ok(!index.includes('friends-requests-panel') && !index.includes('focus-add-friend') && !index.includes('open-own-profile'), 'старая панель заявок и кнопки шапки удалены');
  assert.ok(!index.includes('data-friends-feed') && !js.includes('data-friends-feed'), 'переключатель «Фото / Истории» удалён');
  for (const id of ['bottom-nav', 'mobile-fab', 'bottom-nav-avatar', 'modal-back-btn', 'fail-page-share', 'section-friends', 'sidebar-friends-badge', 'friends-feed', 'friends-login-input', 'lightbox-open-story', 'friends-requests-btn', 'friends-main-view', 'friends-requests-view', 'friends-incoming-list', 'friends-outgoing-panel']) {
    assert.ok(index.includes(`id="${id}"`), `в index.html есть #${id}`);
  }
  assert.ok(!index.includes('friend-requests-overlay'), 'модального окна заявок больше нет');
  const sidebarHtml = index.match(/<aside id="sidebar"[\s\S]*?<\/aside>/)?.[0] || '';
  assert.ok(!/Входящие заявки/.test(sidebarHtml), 'в левом меню нет отдельной вкладки «Входящие заявки»');
  const profileIdx = index.indexOf('data-section="profile"');
  const friendsIdx = index.indexOf('data-section="friends"');
  const updatesIdx = index.indexOf('data-section="updates"');
  assert.ok(profileIdx > 0 && friendsIdx > profileIdx && friendsIdx < updatesIdx, '«Друзья» стоят в меню сразу под «Мой профиль»');
});
