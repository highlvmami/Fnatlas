import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, unlinkSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, net, protocol, screen, session, shell, utilityProcess, type UtilityProcess } from 'electron';
import { autoUpdater } from 'electron-updater';
import { CHOICES, DEFAULT_SETTINGS, type AppEvent, type Kept, type Last, type Recent, type Settings, type UpdateState } from '../api.ts';
import { compilerPath, data, readJson, repoDb } from './places.ts';
import { shared } from '@fnatlas/core/files';
import type { RecordJob } from '@fnatlas/core';
import type { Fix } from '@fnatlas/core/model';
import type { CompareJob, FromWorker, ScoreJob, ToWorker } from './worker.ts';

const REPO = 'highlvmami/Fnatlas';
const hidden = process.env.FNATLAS_HIDDEN === '1'; // testler pencereyi göstermeden çalışır
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
if (hidden) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (!app.requestSingleInstanceLock()) app.quit();

/** Yarım kalan yazma eski dosyayı bozmasın. */
const writeJson = (file: string, value: unknown): void => {
  writeFileSync(data(file + '.tmp'), JSON.stringify(value, null, 2));
  renameSync(data(file + '.tmp'), data(file));
};

function cleanSettings(x: unknown): Settings {
  const s = (x && typeof x === 'object' ? x : {}) as Partial<Settings>;
  const one = <T,>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
  return {
    ...(Object.fromEntries(Object.entries(CHOICES).map(([k, list]) => [k, one(s[k as keyof Settings], list as readonly unknown[], DEFAULT_SETTINGS[k as keyof Settings])])) as Pick<Settings, keyof typeof CHOICES>),
    ...(Object.fromEntries((['possible', 'reopen', 'checkUpdates'] as const).map((k) => [k, typeof s[k] === 'boolean' ? s[k] : DEFAULT_SETTINGS[k]])) as Pick<Settings, 'possible' | 'reopen' | 'checkUpdates'>),
    exclude: Array.isArray(s.exclude) ? s.exclude.filter((e): e is string => typeof e === 'string' && e.length < 300).slice(0, 200) : [],
  };
}

let win: BrowserWindow | null = null;
let settings = DEFAULT_SETTINGS;
let recents: Recent[] = [];
let update: UpdateState = { state: 'idle' };
let root: string | null = null;
let worker: UtilityProcess | null = null;
const replies = new Map<number, (v: unknown) => void>();
/** Kullanıcının başlattığı testler sürüyor. */
let testing = false;
/** Kullanıcının başlattığı çalışma kaydı sürüyor. */
let recording = false;
/** Repo açılınca gidilecek yer. */
let goal: string | null = null;
let nextId = 1;

const send = (e: AppEvent): void => {
  if (win && !win.isDestroyed()) win.webContents.send('event', e);
  if (e.type === 'opening') last = null;
  else if (e.type === 'opened') last = e.impacts[0] ?? null;
  else if (e.type === 'patch' && e.impact) last = e.impact;
  else if (e.type !== 'settings') return;
  if (mini && !mini.isDestroyed()) mini.webContents.send('event', lastNow());
};
let mini: BrowserWindow | null = null;
let last: Last['impact'] = null;
const lastNow = (): Last => ({ repo: root && path.basename(root), impact: last, settings });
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
    } else {
      if (m.type === 'test' && m.state !== 'output') testing = m.state === 'start';
      if (m.type === 'record' && m.state !== 'output' && m.state !== 'step') recording = m.state === 'start';
      send(m);
      if (m.type === 'opened' && goal) (send({ type: 'goto', place: goal }), (goal = null));
    }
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
/** Puan geçmişi ayrı bir süreçte hesaplanır; harita ve kayıtlar beklemez. */
let scorer: UtilityProcess | null = null;
function stopScores(): void {
  const s = scorer;
  scorer = null;
  s?.kill();
}
async function startScores(): Promise<void> {
  if (scorer || !root || multi()) return;
  const at = root, known = (await ask({ type: 'query', name: 'scores', args: [] })) as { ok?: { hash: string; score: unknown; known: boolean }[] } | null;
  if (scorer || root !== at) return;
  const w = (scorer = utilityProcess.fork(path.join(__dirname, 'worker.mjs'), [], { serviceName: 'Fnatlas puan geçmişi', stdio: hidden ? 'inherit' : 'ignore' }));
  send({ type: 'score', state: 'start' });
  w.on('message', (m: FromWorker) => {
    if (scorer !== w || m.type !== 'score') return;
    if (m.state === 'point') post({ type: 'keepScore', hash: m.hash, score: m.score });
    if (m.state === 'done' || m.state === 'failed') stopScores();
    send(m);
  });
  w.on('exit', () => {
    if (scorer !== w) return;
    scorer = null;
    send({ type: 'score', state: 'failed', message: 'worker' });
  });
  w.postMessage({ type: 'scores', root, exclude: settings.exclude, compiler: compilerPath(), have: Object.fromEntries((known?.ok ?? []).filter((p) => p.known).map((p) => [p.hash, p.score])) } as ScoreJob);
}
/** Branch karşılaştırması da ayrı süreçtedir; yenisi başlayınca eskisi bırakılır. */
let comparer: UtilityProcess | null = null;
function stopCompare(): void {
  const c = comparer;
  comparer = null;
  c?.kill();
}
function startCompare(a: string, b: string): void {
  if (!root || multi()) return;
  stopCompare();
  const w = (comparer = utilityProcess.fork(path.join(__dirname, 'worker.mjs'), [], { serviceName: 'Fnatlas karşılaştırma', stdio: hidden ? 'inherit' : 'ignore' }));
  w.on('message', (m: FromWorker) => {
    if (comparer !== w || m.type !== 'compare') return;
    if (m.state !== 'step') stopCompare();
    send(m);
  });
  w.on('exit', () => {
    if (comparer !== w) return;
    comparer = null;
    send({ type: 'compare', state: 'failed', message: 'worker' });
  });
  w.postMessage({ type: 'compare', root, a, b, exclude: settings.exclude, compiler: compilerPath() } satisfies CompareJob);
}
const post = (m: ToWorker): void => startWorker().postMessage(m);

/** Açık repolar; birden çoksa root ortak klasörleridir. */
let dirs: string[] = [];
const multi = (): boolean => dirs.length > 1;
const openRepo = (dir: string): void => openRepos([dir]);
function openRepos(list: string[]): void {
  const many = list.length > 1 ? shared(list) : null;
  if (list.length > 1 && !many) return send({ type: 'notice', key: 'repo.apart' });
  root = many ? many.root : path.resolve(list[0]!);
  dirs = many ? many.repos.map((r) => path.join(many.root, r)) : [root];
  const at = dirs.join(' + '), name = dirs.map((d) => path.basename(d) || d).join(' + ');
  recents = [{ path: at, name, ...(many ? { dirs } : {}) }, ...recents.filter((r) => r.path.toLowerCase() !== at.toLowerCase())].slice(0, 10);
  writeJson('recents.json', recents);
  win?.setTitle(`${name} · Fnatlas`);
  send({ type: 'opening', path: at, name, dirs });
  stopScores();
  stopCompare();
  // Eski çözümleyici sürüyor olabilir; yeni repo temiz bir süreçte açılır.
  const old = worker;
  worker = null;
  // Süren test varsa alt süreçleriyle birlikte kapansın.
  old?.postMessage({ type: 'stopTests' } satisfies ToWorker);
  if (old) setTimeout(() => old.kill(), testing || recording ? 600 : 0);
  testing = recording = false;
  post({ type: 'open', root, repos: many?.repos ?? null, name, db: repoDb(at), exclude: settings.exclude, compiler: compilerPath() });
}
/** Çözümleyiciye sorar ve cevabını bekler. */
const ask = (m: { type: 'source'; file: string } | { type: 'query'; name: string; args: unknown[] }): Promise<unknown> =>
  new Promise((ok) => {
    const id = nextId++;
    replies.set(id, ok);
    post({ ...m, id });
  });
/** Kullanıcının PATH'inde hazır bulunan klasör; PATH ayarına dokunmak gerekmez. */
const shim = (): string => path.join(process.env.LOCALAPPDATA ?? app.getPath('home'), 'Microsoft', 'WindowsApps', 'fnatlas.cmd');
/** Çıktı UTF-8'dir; terminalin kod sayfası sonra eski hâline döner. */
const shimText = (): string => ['@echo off', 'setlocal', 'for /f "tokens=2 delims=:." %%a in (\'chcp\') do set "_cp=%%a"', 'chcp 65001 >nul', `"${process.execPath}" --cli %*`, 'set "_code=%errorlevel%"', 'chcp %_cp% >nul', 'exit /b %_code%', ''].join('\r\n');
const isDir = (p: unknown): p is string => {
  try {
    return typeof p === 'string' && path.isAbsolute(p) && statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const api: Record<string, (...a: unknown[]) => unknown> = {
  init: () => ({ version: app.getVersion(), locale: app.getLocale(), busy: !!root, settings, recents, update }),
  recents: () => recents,
  async pickFolder() {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'] });
    if (!r.canceled && r.filePaths[0]) openRepo(r.filePaths[0]);
  },
  openRecent(p) {
    const known = recents.find((r) => r.path === p);
    if (known && there(known)) openRepos(known.dirs ?? [known.path]);
    else if (known) send({ type: 'failed', message: 'missing' });
  },
  async addRepo() {
    if (!root) return;
    const r = hidden ? { canceled: false, filePaths: [process.env.FNATLAS_PICK ?? ''] } : await dialog.showOpenDialog(win!, { properties: ['openDirectory'] });
    if (!r.canceled && r.filePaths[0]) openRepos([...dirs, r.filePaths[0]]);
  },
  dropRepo(p) {
    if (multi() && dirs.includes(p as string)) openRepos(dirs.filter((d) => d !== p));
  },
  forgetRecent(p) {
    recents = recents.filter((r) => r.path !== p);
    writeJson('recents.json', recents);
  },
  source(file) {
    if (typeof file !== 'string' || !worker) return null;
    return ask({ type: 'source', file });
  },
  query(name, ...args) {
    if (!worker || typeof name !== 'string' || !args.every((a) => typeof a === 'string' && a.length < 200)) return { error: 'geçersiz istek' };
    return ask({ type: 'query', name, args }).then((r) => r ?? { error: 'worker' });
  },
  runTests(files) {
    if (worker && Array.isArray(files) && files.every((f) => typeof f === 'string')) post({ type: 'runTests', files });
  },
  startScores: () => startScores(),
  stopScores() {
    if (scorer) (stopScores(), send({ type: 'score', state: 'stopped' }));
  },
  startCompare(a, b) {
    if ([a, b].every((x) => typeof x === 'string' && x.length > 0 && x.length < 200)) startCompare(a as string, b as string);
  },
  stopCompare: () => stopCompare(),
  async record(job) {
    const j = job as Record<string, unknown> | null, text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 500;
    if (!worker || !j) return;
    const clean: RecordJob | null = j.kind === 'script' && text(j.dir) && text(j.name) ? { kind: 'script', dir: j.dir, name: j.name } : j.kind === 'file' && text(j.file) ? { kind: 'file', file: j.file } : j.kind === 'page' && text(j.url) ? { kind: 'page', url: j.url } : null;
    if (clean) post({ type: 'record', job: clean, recorder: app.isPackaged ? path.join(process.resourcesPath, 'recorder.mjs') : path.join(__dirname, 'recorder.mjs'), hidden });
  },
  stopRecord: () => worker && post({ type: 'stopRecord' }),
  stopTests: () => worker && post({ type: 'stopTests' }),
  terminal(install) {
    if (install === true && app.isPackaged) writeFileSync(shim(), shimText());
    else if (install === false && existsSync(shim())) unlinkSync(shim());
    return existsSync(shim());
  },
  async installExtension() {
    const dir = path.join(process.resourcesPath, 'vscode'), file = existsSync(dir) ? readdirSync(dir).find((f) => f.endsWith('.vsix')) : undefined;
    const command = { vscode: 'code', 'vscode-insiders': 'code-insiders', vscodium: 'codium', cursor: 'cursor', windsurf: 'windsurf' }[settings.editor];
    if (!file) return false;
    return new Promise<boolean>((ok) => execFile('cmd.exe', ['/d', '/c', command, '--install-extension', path.join(dir, file), '--force'], { windowsHide: true, timeout: 90_000 }, (e) => ok(!e)));
  },
  async openInEditor(file, line) {
    if (!root || typeof file !== 'string' || !Number.isInteger(line)) return false;
    const full = path.resolve(root, file);
    if (path.relative(root, full).startsWith('..') || path.isAbsolute(path.relative(root, full)) || !existsSync(full)) return false;
    if (!app.getApplicationNameForProtocol(`${settings.editor}://`)) return false;
    await shell.openExternal(`${settings.editor}://file/${full.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/').replace('%3A', ':')}:${line}`);
    return true;
  },
  viewer: () => ({ js: readFileSync(path.join(__dirname, 'ui', 'page.js'), 'utf8'), css: readFileSync(path.join(__dirname, 'ui', 'style.css'), 'utf8') }),
  async saveFile(name, body) {
    const ext = typeof name === 'string' ? /^[^<>:"/\\|?*]{1,150}\.(html|png|svg|json)$/.exec(name)?.[1] : undefined;
    if (!ext || !(typeof body === 'string' || body instanceof Uint8Array)) return null;
    // Testler kaydetme penceresini açmadan bir klasöre yazar.
    const test = hidden && process.env.FNATLAS_SAVE;
    const file = test ? path.join(test, name as string) : (await dialog.showSaveDialog(win!, { defaultPath: path.join(app.getPath('downloads'), name as string), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })).filePath;
    if (!file) return null;
    writeFileSync(file, body);
    return file;
  },
  copy: (text) => typeof text === 'string' && text.length < 1_000_000 && clipboard.writeText(text),
  clearImpacts: () => post({ type: 'clearImpacts' }),
  saveSettings(s) {
    const old = settings;
    settings = cleanSettings(s);
    writeJson('settings.json', settings);
    nativeTheme.themeSource = settings.theme;
    win?.webContents.setZoomFactor(settings.scale / 100);
    send({ type: 'settings', settings });
    if (root && old.exclude.join('\n') !== settings.exclude.join('\n')) openRepos(dirs);
  },
  keep(repo, kept) {
    // Repo değişirken gelen eski kayıt yenisinin üstüne yazılmasın.
    if (worker && repo === root && kept && typeof kept === 'object' && JSON.stringify(kept).length < 20_000_000) post({ type: 'keep', kept: kept as Kept });
  },
  setFixes(fixes) {
    const ok = (f: unknown): f is Fix => !!f && typeof (f as Fix).from === 'string' && typeof (f as Fix).to === 'string' && ['add', 'hide'].includes((f as Fix).do);
    if (worker && Array.isArray(fixes) && fixes.length < 5000 && fixes.every(ok)) post({ type: 'setFixes', fixes: fixes.map(({ from, to, do: what }) => ({ from, to, do: what })) });
  },
  mini: () => (mini ? mini.close() : openMini()),
  reload: () => win?.webContents.reload(),
  checkUpdate: () => checkUpdate(),
  installUpdate() {
    if (update.state === 'ready') autoUpdater.quitAndInstall(true, true);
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

/** Komut satırında verilen klasörler: Fnatlas.exe C:\repo C:\obur */
const folderArgs = (argv: string[]): string[] => argv.slice(app.isPackaged ? 1 : 2).filter((a) => !a.startsWith('-') && isDir(path.resolve(a))).map((a) => path.resolve(a));
const there = (r: Recent): boolean => (r.dirs ?? [r.path]).every(isDir);

/** --goto=dosya:satır ya da --goto=dosya#ad */
const goalArg = (argv: string[]): string | null => argv.find((a) => a.startsWith('--goto='))?.slice(7, 500) || null;
function openFrom(argv: string[]): boolean {
  const list = folderArgs(argv), place = goalArg(argv);
  if (list.length && list.map((d) => d.toLowerCase()).sort().join() !== dirs.map((d) => d.toLowerCase()).sort().join()) {
    goal = place;
    openRepos(list);
  } else if (place && root) send({ type: 'goto', place });
  return list.length > 0;
}

function createWindow(): void {
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 820, minHeight: 540, show: false,
    title: 'Fnatlas',
    icon: path.join(__dirname, 'icon.ico'),
    backgroundColor: dark ? '#14171C' : '#F5F3EC',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: !hidden },
  });
  win.webContents.on('did-finish-load', () => win?.webContents.setZoomFactor(settings.scale / 100));
  win.once('ready-to-show', () => {
    if (!hidden) return win?.show();
    // Test penceresi ekranın dışında, odak almadan açılır; kareler gerçekten çizilir.
    win?.setPosition(-8000, 0);
    win?.setSkipTaskbar(true);
    win?.showInactive();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => ((win = null), mini?.close()));
  void win.loadURL('app://ui/index.html');
}

/** Üstte kalan küçük pencere: yalnızca son kaydın etkisi. */
function openMini(): void {
  const place = readJson<{ x?: number; y?: number; width?: number; height?: number }>('mini.json', {});
  const n = (v: unknown, d: number, min: number): number => (Number.isFinite(v) ? Math.max(min, Math.round(v as number)) : d);
  const width = n(place.width, 320, 260), height = n(place.height, 300, 140);
  // Ekran değiştiyse pencere görünmeyen bir yerde açılmasın.
  const seen = Number.isFinite(place.x) && Number.isFinite(place.y) && screen.getAllDisplays().some(({ workArea: a }) => place.x! + 60 > a.x && place.x! < a.x + a.width - 60 && place.y! >= a.y - 10 && place.y! < a.y + a.height - 40);
  const area = screen.getPrimaryDisplay().workArea;
  const m = (mini = new BrowserWindow({
    width, height, minWidth: 260, minHeight: 140, show: false, frame: false, alwaysOnTop: true, maximizable: false, fullscreenable: false, minimizable: false,
    x: seen ? Math.round(place.x!) : area.x + area.width - width - 18, y: seen ? Math.round(place.y!) : area.y + area.height - height - 18,
    title: 'Fnatlas', icon: path.join(__dirname, 'icon.ico'), backgroundColor: nativeTheme.shouldUseDarkColors ? '#1A1E24' : '#FBFAF6',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  }));
  m.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  m.webContents.on('will-navigate', (e) => e.preventDefault());
  m.webContents.on('did-finish-load', () => m.webContents.setZoomFactor(settings.scale / 100));
  m.once('ready-to-show', () => {
    if (hidden) (m.setPosition(-8000, 0), m.setSkipTaskbar(true));
    m.showInactive(); // yazarken odağı çalmasın
  });
  m.on('close', () => !hidden && writeJson('mini.json', m.getBounds()));
  m.on('closed', () => ((mini = null), send({ type: 'mini', open: false })));
  void m.loadURL('app://ui/mini.html');
  send({ type: 'mini', open: true });
}
/** Mini pencerenin çağırabildikleri. */
const miniApi: Record<string, (...a: unknown[]) => unknown> = {
  miniInit: () => ({ locale: app.getLocale(), last: lastNow() }),
  miniClose: () => mini?.close(),
  miniGo(place) {
    if (typeof place !== 'string' || !win) return;
    if (win.isMinimized()) win.restore();
    if (!hidden) win.focus();
    send({ type: 'goto', place });
  },
};

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

app.on('second-instance', (_e, argv) => {
  if (win?.isMinimized()) win.restore();
  win?.focus();
  openFrom(argv);
});
app.on('window-all-closed', () => app.quit());

void app.whenReady().then(() => {
  settings = cleanSettings(readJson('settings.json', {}));
  recents = readJson<Recent[]>('recents.json', []).filter((r) => typeof r?.path === 'string' && typeof r.name === 'string' && (r.dirs === undefined || (Array.isArray(r.dirs) && r.dirs.every((d) => typeof d === 'string'))));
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
    const table = own(e) ? api : e.senderFrame?.url === 'app://ui/mini.html' ? miniApi : {};
    if (typeof method !== 'string' || !Object.hasOwn(table, method) || !Array.isArray(args)) throw new Error('geçersiz istek');
    return table[method]!(...args);
  });
  ipcMain.handle('dropped', (e, p: unknown) => {
    if (own(e) && isDir(p)) openRepo(p);
  });
  createWindow();
  // VS Code eklentisi programın yerini buradan öğrenir.
  if (app.isPackaged && !hidden) {
    writeJson('program.json', { exe: process.execPath });
    // Program başka klasöre kurulduysa terminal komutu yeni yeri göstersin.
    if (existsSync(shim()) && readFileSync(shim(), 'utf8') !== shimText()) writeFileSync(shim(), shimText());
  }
  let loaded = false;
  win!.webContents.on('did-finish-load', () => {
    if (loaded) return void (root && openRepos(dirs)); // dil değişince pencere yeniden yüklenir
    loaded = true;
    if (!openFrom(process.argv) && settings.reopen && recents[0] && there(recents[0])) openRepos(recents[0].dirs ?? [recents[0].path]);
  });
  if (settings.checkUpdates) setTimeout(() => void checkUpdate(), 4000);
});
app.on('before-quit', (e) => {
  if (testing && worker) {
    // Önce test süreçleri kapanır, sonra program.
    e.preventDefault();
    testing = false;
    post({ type: 'stopTests' });
    setTimeout(() => app.quit(), 600);
    return;
  }
  root = null;
  stopScores();
  stopCompare();
  worker?.kill();
});
