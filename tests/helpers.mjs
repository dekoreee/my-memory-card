import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole, ResourceLoader } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let serverProc = null;
let serverOrigin = '';
let exitHookBound = false;
const openApps = new Set();

class LocalOnlyResources extends ResourceLoader {
  fetch(url, options) {
    try {
      const u = new URL(url);
      if (u.origin !== serverOrigin) return null; // шрифты и внешние запросы в тестах не тянем
    } catch { return null; }
    return super.fetch(url, options);
  }
}

export async function ensureServer() {
  if (serverOrigin) return serverOrigin;
  const port = 4700 + Math.floor(Math.random() * 500);
  serverProc = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    serverProc.stdout.once('data', resolve);
    serverProc.once('error', reject);
    setTimeout(() => reject(new Error('server start timeout')), 3000);
  });
  serverOrigin = `http://127.0.0.1:${port}`;
  if (!exitHookBound) {
    exitHookBound = true;
    process.once('exit', () => serverProc?.kill('SIGTERM'));
  }
  return serverOrigin;
}

export async function createApp({ path: routePath = '/', storage = {}, fetchImpl = null } = {}) {
  const origin = await ensureServer();
  const virtualConsole = new VirtualConsole();
  const errors = [];
  virtualConsole.on('jsdomError', (err) => {
    if (!/Could not load link|Could not parse CSS/i.test(err.message)) errors.push(err);
  });
  virtualConsole.on('error', (msg) => errors.push(new Error(String(msg))));

  let lastCopied = '';
  const dom = await JSDOM.fromURL(origin + routePath, {
    runScripts: 'dangerously',
    resources: new LocalOnlyResources(),
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      for (const [key, value] of Object.entries(storage)) {
        window.localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
      }
      window.fetch = fetchImpl || (async () => { throw new TypeError('Failed to fetch (offline test)'); });
      window.scrollTo = () => {};
      window.HTMLElement.prototype.scrollIntoView = () => {};
      window.HTMLCanvasElement.prototype.getContext = () => null;
      window.open = () => null;
      window.document.execCommand = (cmd) => {
        if (cmd === 'copy') { lastCopied = window.document.activeElement?.value || ''; return true; }
        return false;
      };
      Object.defineProperty(window.navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => { lastCopied = String(text); } },
      });
    },
  });

  const { window } = dom;
  await waitFor(() => Boolean(window.Krashtest) && Boolean(window.document.querySelector('#weekly-feature .feature-card')));
  // Даём завершиться первоначальному роутингу после fetchRemote()
  await waitFor(() => {
    if (routePath.startsWith('/fail/')) return Boolean(window.document.querySelector('#fail-page-body .story-article'));
    return true;
  });
  await tick(25);

  const app = {
    dom,
    window,
    origin,
    document: window.document,
    errors,
    getCopied: () => lastCopied,
    close: () => {
      openApps.delete(app);
      window.Krashtest?.destroy();
      window.close();
      if (openApps.size === 0 && serverProc) {
        serverProc.kill('SIGTERM');
        serverProc = null;
        serverOrigin = '';
      }
    },
  };
  openApps.add(app);
  return app;
}

export async function waitFor(predicate, timeoutMs = 2500) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout');
    await new Promise((r) => setTimeout(r, 15));
  }
}

export function tick(ms = 30) {
  return new Promise((r) => setTimeout(r, ms));
}

export function fill(document, id, value) {
  const el = document.getElementById(id);
  el.value = value;
  el.dispatchEvent(new el.ownerDocument.defaultView.Event('input', { bubbles: true }));
  el.dispatchEvent(new el.ownerDocument.defaultView.Event('change', { bubbles: true }));
}

export async function registerUser(app, login = 'tester_01', password = 'secret1') {
  app.document.getElementById('auth-btn').click();
  fill(app.document, 'auth-login', login);
  fill(app.document, 'auth-password', password);
  app.document.getElementById('auth-register').click();
  await waitFor(() => app.window.Krashtest.getState().currentUser?.login === login);
}
