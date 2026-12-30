import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, session, shell, utilityProcess, type UtilityProcess } from 'electron';
import { autoUpdater } from 'electron-updater';
import { DEFAULT_SETTINGS, type AppEvent, type Recent, type Settings, type UpdateState } from '../api.ts';
import type { FromWorker, ToWorker } from './worker.ts';

const REPO = 'highlvmami/Fnatlas';
const hidden = process.env.FNATLAS_HIDDEN === '1'; // testler pencereyi göstermeden çalışır
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
if (hidden) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (!app.requestSingleInstanceLock()) app.quit();

const data = (...p: string[]): string => path.join(app.getPath('userData'), ...p);
const readJson = <T>(file: string, fallback: T): T => {
  try {
    return JSON.parse(readFileSync(data(file), 'utf8')) as T;
  } catch {
    return fallback;
  }
};
/** Yarım kalan yazma eski dosyayı bozmasın. */
const writeJson = (file: string, value: unknown): void => {
  writeFileSync(data(file + '.tmp'), JSON.stringify(value, null, 2));
  renameSync(data(file + '.tmp'), data(file));
};

function cleanSettings(x: unknown): Settings {
  const s = (x && typeof x === 'object' ? x : {}) as Partial<Settings>;
  const one = <T,>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
  return {
    theme: one(s.theme, ['system', 'light', 'dark'] as const, DEFAULT_SETTINGS.theme),
    motion: one(s.motion, ['system', 'on', 'off'] as const, DEFAULT_SETTINGS.motion),
    checkUpdates: typeof s.checkUpdates === 'boolean' ? s.checkUpdates : true,
    exclude: Array.isArray(s.exclude) ? s.exclude.filter((e): e is string => typeof e === 'string' && e.length < 300).slice(0, 200) : [],
  };
}

let win: BrowserWindow | null = null;
let settings = DEFAULT_SETTINGS;
let recents: Recent[] = [];
let update: UpdateState = { state: 'idle' };
let root: string | null = null;
let worker: UtilityProcess | null = null;
const replies = new Map<number, (v: string | null) => void>();
let nextId = 1;

const send = (e: AppEvent): void => {
  if (win && !win.isDestroyed()) win.webContents.send('event', e);
};
const setUpdate = (u: UpdateState): void => {
  update = u;
  send({ type: 'update', update });
};

function startWorker(): UtilityProcess {
  if (worker) return worker;
  const w = utilityProcess.fork(path.join(__dirname, 'worker.mjs'), [], { serviceName: 'Fnatlas çözümleyici', stdio: hidden ? 'inherit' : 'ignore' });
  worker = w;
  w.on('message', (m: FromWorker) => {
    if (m.type === 'reply') {
      replies.get(m.id)?.(m.value);
      replies.delete(m.id);
    } else send(m);
  });
  w.on('exit', () => {
    if (worker !== w) return;
    worker = null;
    for (const r of replies.values()) r(null);
    replies.clear();
    if (root) send({ type: 'failed', message: 'worker' });
  });
  return w;
}
const post = (m: ToWorker): void => startWorker().postMessage(m);

function openRepo(dir: string): void {
  root = path.resolve(dir);
  const name = path.basename(root) || root;
  recents = [{ path: root, name }, ...recents.filter((r) => r.path.toLowerCase() !== root!.toLowerCase())].slice(0, 10);
  writeJson('recents.json', recents);
  mkdirSync(data('repos'), { recursive: true });
  const key = createHash('sha1').update(root.toLowerCase()).digest('hex').slice(0, 16);
  win?.setTitle(`${name} · Fnatlas`);
  send({ type: 'opening', path: root, name });
  // Eski çözümleyici sürüyor olabilir; yeni repo temiz bir süreçte açılır.
  const old = worker;
  worker = null;
  old?.kill();
  post({ type: 'open', root, name, db: data('repos', key + '.db'), exclude: settings.exclude, compiler: compilerPath() });
}
const compilerPath = (): string =>
  app.isPackaged ? path.join(process.resourcesPath, 'tsc', 'tsc.exe') : path.join(app.getAppPath(), '../../node_modules/@typescript/typescript-win32-x64/lib/tsc.exe');
const isDir = (p: unknown): p is string => {
  try {
    return typeof p === 'string' && path.isAbsolute(p) && statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const api: Record<string, (...a: unknown[]) => unknown> = {
  init: () => ({ version: app.getVersion(), settings, recents, update }),
  recents: () => recents,
  async pickFolder() {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'] });
    if (!r.canceled && r.filePaths[0]) openRepo(r.filePaths[0]);
  },
  openRecent(p) {
    const known = recents.find((r) => r.path === p);
    if (known && isDir(known.path)) openRepo(known.path);
    else if (known) send({ type: 'failed', message: 'missing' });
  },
  forgetRecent(p) {
    recents = recents.filter((r) => r.path !== p);
    writeJson('recents.json', recents);
  },
  source(file) {
    if (typeof file !== 'string' || !worker) return null;
    return new Promise<string | null>((ok) => {
      const id = nextId++;
      replies.set(id, ok);
      post({ type: 'source', id, file });
    });
  },
  async openInEditor(file, line) {
    if (!root || typeof file !== 'string' || !Number.isInteger(line)) return false;
    const full = path.resolve(root, file);
    if (path.relative(root, full).startsWith('..') || path.isAbsolute(path.relative(root, full)) || !existsSync(full)) return false;
    if (!app.getApplicationNameForProtocol('vscode://')) return false;
    await shell.openExternal(`vscode://file/${full.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/').replace('%3A', ':')}:${line}`);
    return true;
  },
  clearImpacts: () => post({ type: 'clearImpacts' }),
  saveSettings(s) {
    const old = settings;
    settings = cleanSettings(s);
    writeJson('settings.json', settings);
    nativeTheme.themeSource = settings.theme;
    send({ type: 'settings', settings });
    if (root && old.exclude.join('\n') !== settings.exclude.join('\n')) openRepo(root);
  },
  checkUpdate: () => checkUpdate(),
  installUpdate() {
    if (update.state === 'ready') autoUpdater.quitAndInstall(false, true);
  },
  openReleases: () => shell.openExternal(`https://github.com/${REPO}/releases`),
};

autoUpdater.autoDownload = true;
autoUpdater.on('download-progress', (p) => {
  if (update.state === 'downloading') setUpdate({ ...update, percent: Math.round(p.percent) });
});
autoUpdater.on('update-available', (i) => setUpdate({ state: 'downloading', version: i.version, percent: 0 }));
autoUpdater.on('update-not-available', () => setUpdate({ state: 'latest' }));
autoUpdater.on('update-downloaded', (i) => setUpdate({ state: 'ready', version: i.version }));
autoUpdater.on('error', () => {}); // checkUpdate sonucu kendisi açıklar

async function checkUpdate(): Promise<void> {
  if (!app.isPackaged) return setUpdate({ state: 'dev' });
  if (update.state === 'checking' || update.state === 'downloading' || update.state === 'ready') return;
  setUpdate({ state: 'checking' });
  try {
    const r = await autoUpdater.checkForUpdates();
    await r?.downloadPromise;
  } catch (e) {
    // Repo mu gizli, henüz sürüm mü yok, internet mi kesik?
    const status = async (u: string): Promise<number> => (await net.fetch(`https://api.github.com/repos/${REPO}${u}`, { headers: { accept: 'application/vnd.github+json' } })).status;
    try {
      if ((await status('')) === 404) return setUpdate({ state: 'private' });
      if ((await status('/releases/latest')) === 404) return setUpdate({ state: 'none' });
    } catch {
      /* internet yok */
    }
    setUpdate({ state: 'error', message: e instanceof Error ? e.message.split('\n')[0]!.slice(0, 200) : String(e) });
  }
}

/** Komut satırında verilen klasör: Fnatlas.exe C:\repo */
const folderArg = (argv: string[]): string | null => argv.slice(app.isPackaged ? 1 : 2).find((a) => !a.startsWith('-') && isDir(path.resolve(a))) ?? null;

function createWindow(): void {
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 820, minHeight: 540, show: false,
    title: 'Fnatlas',
    icon: path.join(__dirname, 'icon.ico'),
    backgroundColor: dark ? '#14171C' : '#F5F3EC',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: !hidden },
  });
  win.once('ready-to-show', () => {
    if (!hidden) return win?.show();
    // Test penceresi ekranın dışında, odak almadan açılır; kareler gerçekten çizilir.
    win?.setPosition(-8000, 0);
    win?.setSkipTaskbar(true);
    win?.showInactive();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => (win = null));
  void win.loadURL('app://ui/index.html');
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

app.on('second-instance', (_e, argv) => {
  if (win?.isMinimized()) win.restore();
  win?.focus();
  const dir = folderArg(argv);
  if (dir) openRepo(dir);
});
app.on('window-all-closed', () => app.quit());

void app.whenReady().then(() => {
  settings = cleanSettings(readJson('settings.json', {}));
  recents = readJson<Recent[]>('recents.json', []).filter((r) => typeof r?.path === 'string' && typeof r.name === 'string');
  nativeTheme.themeSource = settings.theme;
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  protocol.handle('app', (req) => {
    const name = path.basename(new URL(req.url).pathname);
    const type = TYPES[path.extname(name)];
    const file = path.join(__dirname, 'ui', name);
    if (!type || !existsSync(file)) return new Response('', { status: 404 });
    return new Response(new Uint8Array(readFileSync(file)), { headers: { 'content-type': type, 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' } });
  });
  const own = (e: Electron.IpcMainInvokeEvent): boolean => e.senderFrame?.url === 'app://ui/index.html';
  ipcMain.handle('api', (e, method: unknown, args: unknown) => {
    if (!own(e) || typeof method !== 'string' || !Object.hasOwn(api, method) || !Array.isArray(args)) throw new Error('geçersiz istek');
    return api[method]!(...args);
  });
  ipcMain.handle('dropped', (e, p: unknown) => {
    if (own(e) && isDir(p)) openRepo(p);
  });
  createWindow();
  const dir = folderArg(process.argv);
  if (dir) win!.webContents.once('did-finish-load', () => openRepo(path.resolve(dir)));
  if (settings.checkUpdates) setTimeout(() => void checkUpdate(), 4000);
});
app.on('before-quit', () => {
  root = null;
  worker?.kill();
});
