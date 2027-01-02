// Uygulamayı ekranda göstermeden, boş bir veri klasörüyle açıp yöneten yardımcı.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(what, fn, ms = 20000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e.message;
    }
    await sleep(25);
  }
  throw new Error(`zaman aşımı: ${what} (son: ${JSON.stringify(last)})`);
}

export async function launch({ args = [], data = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-e2e-')), port = Number(process.env.FNATLAS_PORT) || 9351, exe } = {}) {
  exe ??= process.env.FNATLAS_EXE;
  const bin = exe ?? createRequire(import.meta.url)('electron');
  const app = spawn(bin, [...(exe ? [] : [path.resolve(import.meta.dirname, '..')]), ...args, `--remote-debugging-port=${port}`, `--user-data-dir=${data}`], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, FNATLAS_HIDDEN: '1' } });
  let log = '';
  app.stderr.on('data', (d) => (log += d));
  const started = Date.now();
  const target = await until('pencere', async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.url.startsWith('app://ui/index')), 60000);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
  let id = 0;
  const waiting = new Map(), errors = [];
  // Program kapanırsa bekleyen cevaplar sonsuza dek beklemesin.
  ws.onclose = () => { for (const f of waiting.values()) f({ error: { message: 'pencere kapandı' } }); waiting.clear(); };
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) (waiting.get(d.id)?.(d), waiting.delete(d.id));
    else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text);
  };
  const cdp = (method, params = {}) => new Promise((ok, no) => {
    const n = ++id;
    waiting.set(n, (d) => (d.error ? no(new Error(d.error.message)) : ok(d.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  await cdp('Runtime.enable');
  await cdp('Log.enable');
  const run = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const key = async (k, code, modifiers = 0, text) => {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, windowsVirtualKeyCode: code, modifiers, ...(text ? { text } : {}) });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: code, modifiers });
  };
  return {
    app, data, errors, started, cdp, run, key,
    log: () => log,
    /** İkinci pencerede (mini) ifade çalıştırır; pencere yoksa undefined. */
    other: async (part, expression) => {
      const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.url.includes(part));
      if (!t) return undefined;
      const s = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((ok, no) => ((s.onopen = ok), (s.onerror = no)));
      const r = await new Promise((ok) => ((s.onmessage = (m) => ok(JSON.parse(m.data))), s.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))));
      s.close();
      return r.result.result.value ?? r.result.exceptionDetails?.exception?.description;
    },
    type: (text) => cdp('Input.insertText', { text }),
    click: async (x, y) => {
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    },
    shot: async (file) => writeFileSync(file, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
    ready: () => until('repo açılışı', () => run(`!!document.querySelector('#status span') && !document.querySelector('#cover').children.length`), 60000),
    close: async (keep = false) => {
      const gone = new Promise((r) => app.once('exit', r));
      void cdp('Browser.close').catch(() => {});
      await Promise.race([gone, sleep(4000)]);
      if (app.exitCode === null) app.kill();
      ws.close();
      await sleep(300);
      if (!keep) try { rmSync(data, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows dosyayı geç bırakabilir */ }
    },
  };
}

/** Dosyayı görünmeyen gerçek bir tarayıcıda, boş bir profille açar. */
export async function browse(bin, url, port = 9377) {
  const data = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-tarayici-'));
  const app = spawn(bin, ['--headless=new', '--no-first-run', '--window-size=1280,820', `--remote-debugging-port=${port}`, `--user-data-dir=${data}`, 'about:blank'], { stdio: 'ignore' });
  const target = await until('tarayıcı', async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.type === 'page'), 30000);
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map(), errors = [];
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
  let id = 0;
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) (waiting.get(d.id)?.(d), waiting.delete(d.id));
    else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text);
  };
  const cdp = (method, params = {}) => new Promise((ok) => (waiting.set(++id, (d) => ok(d.result)), ws.send(JSON.stringify({ id, method, params }))));
  await cdp('Runtime.enable');
  await cdp('Log.enable');
  await cdp('Page.navigate', { url });
  return {
    errors,
    run: async (expression) => {
      const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    shot: async (file) => writeFileSync(file, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
    close: async () => {
      const gone = new Promise((r) => app.once('exit', r));
      void cdp('Browser.close');
      await Promise.race([gone, sleep(4000)]);
      if (app.exitCode === null) app.kill();
      await sleep(300);
      rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}
