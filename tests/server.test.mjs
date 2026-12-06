import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('server.mjs отдаёт статику и index.html для /fail/:id и /u/:login', async (t) => {
  const port = 4300 + Math.floor(Math.random() * 300);
  const proc = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => proc.kill('SIGTERM'));

  await new Promise((resolve, reject) => {
    proc.stdout.once('data', resolve);
    proc.once('error', reject);
    setTimeout(() => reject(new Error('server start timeout')), 3000);
  });

  const base = `http://127.0.0.1:${port}`;
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  assert.match(home.headers.get('cache-control') || '', /no-store/, 'HTML не должен кэшироваться');
  const homeHtml = await home.text();
  assert.match(homeHtml, /script\.js\?v=\d/, 'у script.js должна быть версия против устаревшего кэша');
  assert.match(homeHtml, /style\.css\?v=\d/, 'у style.css должна быть версия против устаревшего кэша');

  for (const route of ['/fail/local_demo_1', '/fail/123', '/u/kirill.demo', '/gallery', '/friends', '/friends/requests']) {
    const res = await fetch(base + route);
    assert.equal(res.status, 200, route);
    assert.equal(await res.text(), homeHtml, `${route} должен возвращать index.html`);
  }

  const css = await fetch(`${base}/style.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);

  const versionedJsPath = homeHtml.match(/src="([^"]*script\.js\?v=[^"]+)"/)[1];
  const js = await fetch(`${base}/${versionedJsPath}`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.match(js.headers.get('cache-control') || '', /no-store/, 'JS не должен кэшироваться');
  assert.match(await js.text(), /openAvatarDialog/, 'сервер отдаёт актуальный script.js с обработчиком аватара');

  // /download отдаёт 4 файла сайта как вложения и не пускает к приватным файлам
  const dlPage = await fetch(`${base}/download`);
  assert.equal(dlPage.status, 200);
  assert.match(await dlPage.text(), /Скачать 4 файла/);
  for (const name of ['index.html', 'style.css', 'script.js', 'rules.html']) {
    const res = await fetch(`${base}/download/${name}`);
    assert.equal(res.status, 200, name);
    assert.equal(res.headers.get('content-disposition'), `attachment; filename="${name}"`);
    assert.ok((await res.text()).length > 100);
  }
  assert.equal((await fetch(`${base}/download/server.mjs`)).status, 404);
  assert.equal((await fetch(`${base}/download/../package.json`)).status, 404);

  // Сервер не отдаёт исходники сервера, package.json и тесты наружу.
  for (const privatePath of ['/server.mjs', '/package.json', '/.git/config']) {
    const res = await fetch(base + privatePath);
    assert.equal(res.status, 404, `${privatePath} не должен быть публичным`);
  }
});
