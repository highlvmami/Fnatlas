import { spawn, type ChildProcess } from 'node:child_process';
import { watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { churn, coverage, createCompiler7, dirty, Engine, isShown, isTest, risk, Store, testRuns, unused, type FileResult, type Fix } from '@fnatlas/core';
import type { AppEvent, Kept } from '../api.ts';

/** Çözümleme arayüzden ayrı bir süreçte yapılır; büyük repoda bile pencere donmaz. */
export type ToWorker = { type: 'open'; root: string; name: string; db: string; exclude: string[]; compiler: string } | { type: 'source'; id: number; file: string } | { type: 'clearImpacts' } | { type: 'query'; id: number; name: string; args: unknown[] } | { type: 'runTests'; files: string[] } | { type: 'stopTests' } | { type: 'keep'; kept: Kept } | { type: 'setFixes'; fixes: Fix[] };
export type FromWorker = AppEvent | { type: 'reply'; id: number; value: unknown };

const port = process.parentPort;
const send = (m: FromWorker): void => port.postMessage(m);
let engine: Engine | null = null;
let store: Store | null = null;
let watcher: FSWatcher | null = null;
let queue: Promise<void> = Promise.resolve();
const run = (job: () => Promise<void>): void => {
  queue = queue.then(job).catch((e: unknown) => {
    console.error(e);
    send({ type: 'failed', message: e instanceof Error ? e.message : String(e) });
  });
};
const slim = (r: FileResult): FileResult => ({ ...r, props: [] });

let changed = new Set<string>();
let first = 0;
let rescan = false;
let timer: NodeJS.Timeout | undefined;
/** Düzenleyiciler bir kayıtta birkaç kez yazar; kısa bir süre beklenip birleştirilir. */
function touched(): void {
  clearTimeout(settling); // önce kayıt, arka plan işi sonra
  first ||= Date.now();
  clearTimeout(timer);
  timer = setTimeout(() => {
    const batch = changed, time = first, full = rescan;
    changed = new Set();
    first = 0;
    rescan = false;
    run(async () => {
      if (!engine) return;
      if (full) for (const f of await engine.changedOnDisk()) batch.add(f);
      publish(await engine.apply([...batch]), time);
      settleSoon();
    });
  }, 30);
}
function publish(r: { impact: Awaited<ReturnType<Engine['apply']>>['impact']; files: string[] }, time: number): void {
  if (!engine || (!r.files.length && !r.impact)) return;
  const files = r.files.flatMap((f) => (engine!.graph.results.has(f) ? [slim(engine!.graph.results.get(f)!)] : []));
  send({ type: 'patch', files, deleted: r.files.filter((f) => !engine!.graph.results.has(f)), impact: r.impact, time });
}
/** Dolaylı dosyalar küçük parçalar hâlinde yenilenir; araya giren kayıt beklemez. */
let settling: NodeJS.Timeout | undefined;
function settleSoon(wait = 500): void {
  clearTimeout(settling);
  settling = setTimeout(
    () =>
      run(async () => {
        if (!engine) return;
        const { files, left } = engine.settle(25);
        publish({ impact: null, files }, Date.now());
        if (left) settleSoon(8);
      }),
    wait,
  );
}

function kept(s: Store): Kept | null {
  try {
    return JSON.parse(s.meta('ui') ?? 'null') as Kept | null;
  } catch {
    return null;
  }
}

async function query(name: string, args: unknown[]): Promise<unknown> {
  if (!engine) throw new Error('repo açık değil');
  const e = engine;
  if (name === 'risk') return risk(e, String(args[0] ?? 'HEAD'));
  if (name === 'unused') return unused(e.root, e.graph, (f) => e.source(f));
  if (name === 'churn') return churn(e.root);
  if (name === 'dirty') return dirty(e.root);
  if (name === 'coverage') return coverage(e.root, e.graph);
  throw new Error('bilinmeyen soru');
}

// ---- testler: yalnızca kullanıcı düğmeye basınca ----
let testing: ChildProcess | null = null;
let stopped = false;
function stopTests(): void {
  stopped = true;
  // Test çalıştırıcılar alt süreç açar; hepsi birlikte kapatılır.
  if (testing?.pid) spawn('taskkill', ['/PID', String(testing.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
}
async function runTests(files: string[]): Promise<void> {
  if (testing || !engine) return;
  const e = engine;
  const known = files.filter((f) => typeof f === 'string' && isTest(f) && e.graph.results.has(f));
  const { runs, unknown } = testRuns(e.root, known);
  stopped = false;
  let code = 0;
  send({ type: 'test', state: 'start', files: known.length });
  for (const r of runs) {
    if (stopped) break;
    code = (await new Promise<number>((ok) => {
      const p = (testing = spawn('node', r.args, { cwd: path.join(e.root, r.cwd), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } }));
      for (const s of [p.stdout!, p.stderr!]) {
        s.setEncoding('utf8');
        s.on('data', (text: string) => send({ type: 'test', state: 'output', text: text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '') }));
      }
      p.on('error', (x) => (send({ type: 'test', state: 'output', text: (x as NodeJS.ErrnoException).code === 'ENOENT' ? 'Node.js bulunamadı / Node.js not found' : x.message }), ok(1)));
      p.on('close', (c) => ok(c ?? 1));
    })) || code;
  }
  testing = null;
  send({ type: 'test', state: 'done', code: stopped ? null : code || (unknown.length ? 1 : 0), unknown });
}

function follow(root: string): void {
  watcher = watch(root, { recursive: true }, (event, name) => {
    if (name === null) rescan = true; // bildirim kuyruğu taştı
    else {
      const f = name.replace(/\\/g, '/');
      if (/(?:^|\/)(?:\.git|node_modules)(?:\/|$)/.test(f)) return;
      if (isShown(f)) changed.add(f);
      else if (event === 'rename' && !/\.[^/]+$/.test(f)) rescan = true; // klasör eklendi, taşındı ya da silindi
      else if (f.endsWith('.gitignore')) rescan = true;
      else return;
    }
    touched();
  });
  watcher.on('error', (e) => send({ type: 'failed', message: e.message }));
}

port.on('message', ({ data }: { data: ToWorker }) => {
  if (data.type === 'source') return send({ type: 'reply', id: data.id, value: engine?.source(data.file) ?? null });
  if (data.type === 'clearImpacts') return store?.clearImpacts();
  if (data.type === 'keep') return store?.setMeta('ui', JSON.stringify(data.kept));
  if (data.type === 'setFixes') {
    store?.setMeta('links', JSON.stringify(data.fixes));
    // Kayıtlarla aynı sıraya girer; süren hesap yarıda değişmez.
    return run(async () => engine?.graph.fix(data.fixes));
  }
  if (data.type === 'stopTests') return stopTests();
  if (data.type === 'runTests') return void runTests(data.files);
  if (data.type === 'query') {
    const { id, name, args } = data;
    // Kayıtla aynı sıraya girer; yarım kalmış bir harita sorgulanmaz.
    queue = queue.then(async () => send({ type: 'reply', id, value: await query(name, args).then((ok) => ({ ok }), (e: unknown) => ({ error: e instanceof Error ? e.message.split('\n')[0]! : String(e) })) }));
    return;
  }
  run(async () => {
    watcher?.close();
    engine?.close();
    engine = null;
    const t = performance.now();
    let scanned = false;
    store = new Store(data.db);
    engine = await Engine.open(data.root, {
      createCompiler: (root, groups) => createCompiler7(root, groups, data.compiler),
      store,
      exclude: data.exclude,
      onProgress: (p) => {
        scanned ||= p.stage !== 'list';
        send({ type: 'progress', ...p });
      },
    });
    send({ type: 'opened', path: data.root, name: data.name, files: [...engine.graph.results.values()].map(slim), impacts: store.impacts(), fixes: store.fixes(), kept: kept(store), ms: Math.round(performance.now() - t), cached: !scanned });
    follow(data.root);
    // Önbellekten açıldıysa derleyici şimdi ısınır; ilk kayıt beklemez.
    setTimeout(() => run(async () => engine?.warm()), 300);
  });
});
