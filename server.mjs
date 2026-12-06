// Минимальный статический сервер КРАШТЕСТА без зависимостей.
// Отдаёт index.html для чистых URL /fail/:id и /u/:login.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.zip': 'application/zip',
};

const PUBLIC_FILES = new Set([
  'index.html', 'rules.html', 'style.css', 'script.js', '_headers',
]);

// Файлы, доступные для скачивания через /download/<имя> (только явный белый список)
const DOWNLOADABLE_FILES = new Set([
  'krashtest-4-files-v1.3.10.zip',
  'krashtest-v1.3.10.zip',
  'index.html',
  'style.css',
  'script.js',
  'rules.html',
]);

const DOWNLOAD_PAGE = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Скачать КРАШТЕСТ · v1.3.10</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0f;color:#f2f2f7;font:16px/1.5 system-ui,sans-serif;padding:24px}
  main{width:100%;max-width:460px;background:#14141d;border:1px solid #262636;border-radius:16px;padding:28px}
  h1{margin:0 0 6px;font-size:1.45rem}p{margin:0 0 18px;color:#a5a5b8;font-size:.92rem}
  h2{margin:22px 0 10px;font-size:.82rem;text-transform:uppercase;letter-spacing:.06em;color:#7c7c90}
  a.btn{display:block;text-decoration:none;text-align:center;padding:12px 16px;border-radius:10px;margin:8px 0;font-weight:600;background:#222232;color:#f2f2f7;border:1px solid #32324a}
  a.btn:hover{border-color:#ff4757}
  a.primary{background:#ff4757;border-color:#ff4757;color:#fff}
  a.back{display:inline-block;margin-top:18px;color:#a5a5b8;font-size:.9rem}
</style></head><body><main>
  <h1>Скачать сайт · v1.3.10</h1>
  <p>Нажмите на кнопку — браузер сразу сохранит файл в «Загрузки».</p>
  <a class="btn primary" href="/download/krashtest-4-files-v1.3.10.zip" download>⬇ Скачать 4 файла одним ZIP (96 КБ)</a>
  <h2>Или каждый файл по отдельности</h2>
  <a class="btn" href="/download/index.html" download>index.html</a>
  <a class="btn" href="/download/style.css" download>style.css</a>
  <a class="btn" href="/download/script.js" download>script.js</a>
  <a class="btn" href="/download/rules.html" download>rules.html</a>
  <h2>Весь проект (сервер, тесты, миграция Supabase)</h2>
  <a class="btn" href="/download/krashtest-v1.3.10.zip" download>⬇ krashtest-v1.3.10.zip (147 КБ)</a>
  <a class="back" href="/">← Вернуться в Музей провалов</a>
</main></body></html>`;

async function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath).replace(/^\/+/, '');
  if (!clean) return path.join(ROOT, 'index.html');
  const segments = clean.split('/');
  if (segments.some((seg) => seg.startsWith('.'))) return null;
  if (PUBLIC_FILES.has(clean)) return path.join(ROOT, clean);
  // Клиентские маршруты SPA: /fail/123, /u/kirill.demo (точка в логине — не расширение файла)
  if (['fail', 'u', 'gallery', 'profile', 'updates', 'saved', 'friends'].includes(segments[0])) {
    return path.join(ROOT, 'index.html');
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end('Method Not Allowed');
      return;
    }
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/download') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store, max-age=0' });
      res.end(req.method === 'HEAD' ? undefined : DOWNLOAD_PAGE);
      return;
    }

    const downloadName = pathname.startsWith('/download/') ? decodeURIComponent(pathname.slice('/download/'.length)) : null;
    if (downloadName !== null) {
      if (!DOWNLOADABLE_FILES.has(downloadName)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const downloadPath = path.join(ROOT, downloadName);
      const info = await stat(downloadPath);
      if (!info.isFile()) throw new Error('Not a file');
      const body = await readFile(downloadPath);
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(downloadName).toLowerCase()] || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${downloadName}"`,
        'Content-Length': body.length,
        'Cache-Control': 'no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }

    const filePath = await resolveFile(url.pathname);
    if (!filePath) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('Not a file');
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') res.end();
    else res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`КРАШТЕСТ запущен: http://${HOST}:${PORT}`);
});
