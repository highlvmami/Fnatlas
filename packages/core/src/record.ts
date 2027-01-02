import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Graph } from './graph.ts';
import { shortName } from './names.ts';
import { Tap, type Batch, type Spot } from './tap.ts';

/** Kullanıcının seçtiği iş. Serbest komut yoktur: package.json'daki bir betik, repodaki bir dosya ya da yerel bir adres. */
export type RecordJob = { kind: 'script'; dir: string; name: string } | { kind: 'file'; file: string } | { kind: 'page'; url: string };
export interface Step {
  /** Kaydın başından beri geçen süre, ms. */
  at: number;
  ids: string[];
}
export interface Recording {
  time: number;
  /** Ne kaydedildi: betik adı, dosya ya da adres (parametresiz). */
  what: string;
  ms: number;
  steps: Step[];
  /** n: çalışma sayısı (dosyanın üst düzey kodunda ve adı eşleşmeyen yerlerde null); ms ve own örneklemeyle tahmindir. */
  places: Record<string, { n: number | null; ms: number; own: number }>;
  /** Örneklerde görülen doğrudan çağrılar. */
  calls: { from: string; to: string; n: number }[];
  /** Adım sınırı doldu; sayılar sürdü ama oynatma yarıda kaldı. */
  cut: boolean;
}
const MAX_STEPS = 5000;

/** Gelen parçaları haritadaki yerlere bağlar. */
export class Recorder {
  private readonly graph: Graph;
  private readonly from = Date.now();
  readonly result: Recording;
  private readonly calls = new Map<string, { from: string; to: string; n: number }>();
  private readonly known = new Map<string, { id: string; own: boolean } | null>();
  constructor(graph: Graph, what: string) {
    this.graph = graph;
    this.result = { time: this.from, what, ms: 0, steps: [], places: {}, calls: [], cut: false };
  }
  /** own: fonksiyonun kendisi; değilse onun içindeki adsız bir fonksiyon. */
  private place([file, line, name]: Spot): { id: string; own: boolean } | null {
    const key = `${file}\n${line}\n${name}`;
    let p = this.known.get(key);
    if (p !== undefined) return p;
    const r = this.graph.results.get(file), short = shortName(name);
    if (!r) p = null;
    else if (!line) p = { id: file, own: false };
    else {
      const around = r.symbols.filter((s) => s.line <= line && s.endLine >= line).sort((a, b) => a.endLine - a.line - (b.endLine - b.line) || b.line - a.line);
      const same = short ? around.find((s) => shortName(s.name) === short) : undefined;
      p = same ? { id: same.id, own: true } : { id: around[0]?.id ?? file, own: false };
    }
    this.known.set(key, p);
    return p;
  }
  add(b: Batch): Step | null {
    const { places, steps } = this.result, ids = new Set<string>();
    for (const [file, line, name, n] of b.hits) {
      const p = this.place([file, line, name]);
      if (!p) continue;
      const x = (places[p.id] ??= { n: null, ms: 0, own: 0 });
      if (p.own) x.n = (x.n ?? 0) + n;
      ids.add(p.id);
    }
    for (const [file, line, name, ms, own] of b.times) {
      const p = this.place([file, line, name]);
      if (!p) continue;
      const x = (places[p.id] ??= { n: null, ms: 0, own: 0 });
      if (p.own || !line) x.ms += ms; // içteki adsız fonksiyonun süresi dıştakine zaten sayılıyor
      x.own += own;
    }
    for (const [f, t, n] of b.calls) {
      const from = this.place(f)?.id, to = this.place(t)?.id;
      if (!from || !to || from === to) continue;
      const key = `${from}\n${to}`, c = this.calls.get(key) ?? { from, to, n: 0 };
      c.n += n;
      this.calls.set(key, c);
    }
    if (!ids.size) return null;
    const step = { at: Math.max(0, b.at - this.from), ids: [...ids] };
    if (steps.length < MAX_STEPS) steps.push(step);
    else this.result.cut = true;
    return step;
  }
  finish(): Recording {
    const r = this.result;
    r.ms = Date.now() - this.from;
    r.steps.sort((a, b) => a.at - b.at);
    for (const p of Object.values(r.places)) (p.ms = Math.round(Math.max(p.ms, p.own) * 10) / 10), (p.own = Math.round(p.own * 10) / 10);
    r.calls = [...this.calls.values()].sort((a, b) => b.n - a.n).slice(0, 5000);
    return r;
  }
}

/** Kaydedilebilecek package.json betikleri. Hiçbir şey çalıştırmaz. */
export function scripts(root: string, graph: Graph): { dir: string; name: string; command: string }[] {
  const out: { dir: string; name: string; command: string }[] = [];
  for (const f of [...graph.results.keys()].filter((x) => /(?:^|\/)package\.json$/.test(x)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)).slice(0, 50))
    try {
      const s: unknown = JSON.parse(readFileSync(path.join(root, f), 'utf8')).scripts;
      for (const [name, command] of Object.entries(s ?? {})) if (/^[\w:.-]+$/.test(name) && typeof command === 'string') out.push({ dir: path.posix.dirname(f), name, command: command.slice(0, 200) });
    } catch {
      /* okunamayan package.json */
    }
  return out;
}

export interface Live {
  /** Programı alt süreçleriyle birlikte kapatır; done yine çağrılır. */
  stop: () => void;
}
export interface RecordOptions {
  root: string;
  graph: Graph;
  job: RecordJob;
  /** Programa eklenecek kaydedicinin dosyası. */
  recorder: string;
  /** Repodaki dosyanın içeriği. */
  source: (file: string) => string | null;
  onStep: (s: Step) => void;
  onOutput: (text: string) => void;
  /** code: programın çıkış kodu; durdurulduysa ya da tarayıcıysa null. */
  onDone: (r: Recording, code: number | null) => void;
  /** Testler: tarayıcı penceresiz açılır. */
  headless?: boolean;
}
const kill = (pid: number | undefined): void => void (pid && execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {}));
/** Yalnızca bu bilgisayardaki adresler. */
export function localUrl(text: string): URL | null {
  try {
    const u = new URL(/^https?:\/\//i.test(text) ? text : `http://${text}`);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && /^(?:localhost|127\.0\.0\.1|\[::1\]|(?:[\w-]+\.)+localhost)$/i.test(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

/** Kullanıcı başlatınca programı çalıştırır ve çalışan fonksiyonları toplar. Hatalı iş atılır. */
export async function record(o: RecordOptions): Promise<Live> {
  return o.job.kind === 'page' ? page(o, o.job.url) : node(o, o.job);
}

async function node(o: RecordOptions, job: Exclude<RecordJob, { kind: 'page' }>): Promise<Live> {
  let command: string, args: string[], cwd = o.root;
  if (job.kind === 'script') {
    if (!scripts(o.root, o.graph).some((s) => s.dir === job.dir && s.name === job.name)) throw new Error('script');
    cwd = path.join(o.root, job.dir);
    [command, args] = ['cmd.exe', ['/d', '/s', '/c', `npm run ${job.name}`]]; // ad yalnızca harf, rakam ve :.-_ içerir
  } else {
    if (!o.graph.results.has(job.file) || !/\.[cm]?[jt]s$/.test(job.file)) throw new Error('file');
    [command, args] = ['node', [path.join(o.root, job.file)]];
  }
  const rec = new Recorder(o.graph, job.kind === 'script' ? `npm run ${job.name}` : job.file), pipe = `\\\\.\\pipe\\fnatlas-${randomUUID()}`;
  const server = net.createServer((c) => {
    let rest = '';
    c.setEncoding('utf8');
    c.on('data', (d: string) => {
      const lines = (rest + d).split('\n');
      rest = lines.pop()!;
      for (const l of lines) {
        const s = rec.add(JSON.parse(l) as Batch);
        if (s) o.onStep(s);
      }
    });
    c.on('error', () => {});
  });
  await new Promise<void>((ok, no) => server.once('error', no).listen(pipe, ok));
  const old = process.env.NODE_OPTIONS;
  const p = spawn(command, args, {
    cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', NODE_OPTIONS: `${old ? old + ' ' : ''}--import=${pathToFileURL(o.recorder).href}`, FNATLAS_RECORD: pipe, FNATLAS_RECORD_ROOT: o.root },
  });
  let stopped = false, over = false;
  const end = (code: number | null): void => {
    if (over) return;
    over = true;
    // Kanalda kalan son parçalar okunsun.
    setTimeout(() => (server.close(), o.onDone(rec.finish(), stopped ? null : code)), 150);
  };
  for (const s of [p.stdout!, p.stderr!]) {
    s.setEncoding('utf8');
    s.on('data', (t: string) => o.onOutput(t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')));
  }
  p.on('error', (e) => (o.onOutput((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'Node.js bulunamadı / Node.js not found' : e.message), end(1)));
  p.on('close', (c) => end(c ?? 1));
  return { stop: () => ((stopped = true), kill(p.pid)) };
}

const BROWSERS = ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'];
/** Kullanıcının tarayıcı profiline dokunmaz: boş bir profil açılır, kayıt bitince silinir. */
async function page(o: RecordOptions, address: string): Promise<Live> {
  const url = localUrl(address);
  if (!url) throw new Error('url');
  const bases = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter((x): x is string => !!x);
  const exe = BROWSERS.flatMap((b) => bases.map((d) => path.join(d, b))).find(existsSync);
  if (!exe) throw new Error('browser');
  const rec = new Recorder(o.graph, url.origin + url.pathname), data = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-kayit-')), port = path.join(data, 'DevToolsActivePort');
  const p = spawn(exe, ['--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${data}`, ...(o.headless ? ['--headless=new'] : []), 'about:blank'], { stdio: 'ignore' });
  let timer: NodeJS.Timeout | undefined, over = false, ws: WebSocket | null = null;
  const end = (): void => {
    if (over) return;
    over = true;
    clearInterval(timer);
    ws?.close();
    kill(p.pid);
    setTimeout(() => void rmTemp(data), 1500);
    o.onDone(rec.finish(), null);
  };
  p.on('error', end);
  p.on('exit', end);
  try {
    let target: { webSocketDebuggerUrl: string } | undefined;
    for (let i = 0; i < 150 && !target && !over; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (!existsSync(port)) continue;
      const list = (await (await fetch(`http://127.0.0.1:${readFileSync(port, 'utf8').split('\n')[0]}/json`)).json().catch(() => [])) as { type: string; webSocketDebuggerUrl: string }[];
      target = list.find((t) => t.type === 'page');
    }
    if (!target) throw new Error('browser');
    const w = (ws = new WebSocket(target.webSocketDebuggerUrl)), waiting = new Map<number, (r: unknown) => void>();
    await new Promise<void>((ok, no) => ((w.onopen = () => ok()), (w.onerror = () => no(new Error('browser')))));
    let id = 0;
    const post = (method: string, params: Record<string, unknown>, done: (r: any) => void): void => {
      waiting.set(++id, done);
      if (w.readyState === w.OPEN) w.send(JSON.stringify({ id, method, params }));
    };
    const same = (a: string, b: string): boolean => a.replace(/\r\n?/g, '\n').trimEnd() === b.replace(/\r\n?/g, '\n').trimEnd();
    const files = [...o.graph.results.keys()];
    const tap = new Tap({
      post, emit: (b) => { const s = rec.add(b); if (s) o.onStep(s); },
      wanted: (u) => /^https?:/.test(u) && !/\/(?:node_modules|@vite|@id)\//.test(u),
      // Adresin sonu dosya yoluyla eşleşmeli; içerik de tutmalı ki satırlar doğru olsun.
      locate: (u, text, mapped) => {
        let name: string;
        try {
          name = decodeURIComponent(new URL(u).pathname).replace(/^[./]+/, '');
        } catch {
          return null;
        }
        if (!name || /(?:^|\/)node_modules\//.test(name)) return null;
        const near = files.filter((f) => f === name || f.endsWith('/' + name)), exact = text === null ? [] : near.filter((f) => same(o.source(f) ?? '', text));
        return exact[0] ?? (mapped && text === null && near.length === 1 ? near[0]! : null);
      },
      read: (u, done) => void (new URL(u).origin === url.origin ? fetch(u).then((r) => (r.ok ? r.text() : null)).catch(() => null) : Promise.resolve(null)).then(done),
    });
    w.onmessage = (m) => {
      const d = JSON.parse(String(m.data)) as { id?: number; method?: string; params?: any; result?: unknown };
      if (d.id) (waiting.get(d.id)?.(d.result ?? null), waiting.delete(d.id));
      else if (d.method === 'Debugger.scriptParsed') tap.parsed(d.params);
    };
    w.onclose = end;
    await new Promise<void>((ok) => tap.start(ok));
    post('Page.navigate', { url: url.href }, () => {});
    let turn = 0;
    timer = setInterval(() => tap.tick(++turn % 8 === 0), 120);
    return { stop: () => (clearInterval(timer), setTimeout(end, 1500), tap.tick(true, end)) };
  } catch (e) {
    over = true;
    kill(p.pid);
    setTimeout(() => void rmTemp(data), 1500);
    throw e;
  }
}
async function rmTemp(dir: string): Promise<void> {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  } catch {
    /* tarayıcı hâlâ kapanıyor; geçici klasörde kalır */
  }
}
