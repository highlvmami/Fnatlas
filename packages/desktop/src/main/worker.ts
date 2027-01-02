import { spawn, type ChildProcess } from 'node:child_process';
import { watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { audit, branches, churn, compare, coverage, createCompiler7, dirty, Engine, isShown, evolution, isTest, keepScores, keptScores, points, record, risk, rules, scoreHistory, scripts, Store, testRuns, timeline, together, unused, type FileResult, type Fix, type Live, type Recording, type RecordJob, type Score } from '@fnatlas/core';
import type { AppEvent, Kept } from '../api.ts';

/** Çözümleme arayüzden ayrı bir süreçte yapılır; büyük repoda bile pencere donmaz. */
export type ToWorker = { type: 'open'; root: string; repos: string[] | null; name: string; db: string; exclude: string[]; compiler: string } | { type: 'source'; id: number; file: string } | { type: 'clearImpacts' } | { type: 'query'; id: number; name: string; args: unknown[] } | { type: 'runTests'; files: string[] } | { type: 'stopTests' } | { type: 'record'; job: RecordJob; recorder: string; hidden: boolean } | { type: 'stopRecord' } | { type: 'keep'; kept: Kept } | { type: 'setFixes'; fixes: Fix[] } | { type: 'keepScore'; hash: string; score: Score | null };
/** Ayrı süreçte: seçilmiş commit'lerin puanları. */
export type ScoreJob = { type: 'scores'; root: string; exclude: string[]; compiler: string; have: Record<string, Score | null> };
/** Ayrı süreçte: iki branch'in karşılaştırılması. */
export type CompareJob = { type: 'compare'; root: string; a: string; b: string; exclude: string[]; compiler: string };
export type FromWorker = AppEvent | { type: 'reply'; id: number; value: unknown };

const port = process.parentPort;
const send = (m: FromWorker): void => port.postMessage(m);
let engine: Engine | null = null;
let store: Store | null = null;
const watchers: FSWatcher[] = [];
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
  // Kural dosyası yoksa hiçbir iş yapmaz.
  const broke = r.impact ? rules(engine).violations.filter((v) => r.impact!.files.includes(v.at)) : [];
  send({ type: 'patch', files, deleted: r.files.filter((f) => !engine!.graph.results.has(f)), impact: r.impact, broke, time });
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
  if (name === 'audit') return audit(e);
  if (name === 'dirty') return dirty(e.root, e.repos);
  if (name === 'recordings') return { scripts: scripts(e.root, e.graph), last: lastRecording() };
  if (name === 'coverage') return coverage(e.root, e.graph);
  throw new Error('bilinmeyen soru');
}

/** Yalnızca git geçmişine bakan sorular; kayıtların sırasını bekletmez. */
const PAST: Record<string, (e: Engine, args: unknown[]) => Promise<unknown>> = {
  timeline: (e) => timeline(e.root),
  branches: (e) => branches(e.root),
  together: (e) => together(e.root, (f) => e.graph.has(f)),
  evolution: (e, [id]) => evolution(e, String(id)),
  scores: async (e) => {
    const have = keptScores(store ?? undefined, exclude);
    return (await points(e.root, SCORES)).list.map((p) => ({ ...p, score: have[p.hash] ?? null, known: p.hash in have }));
  },
};
const SCORES = 10;
let exclude: string[] = [];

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

// ---- çalışma kaydı: yalnızca kullanıcı düğmeye basınca ----
let live: Live | 'starting' | null = null;
function lastRecording(): Recording | null {
  try {
    return JSON.parse(store?.meta('recording') ?? 'null') as Recording | null;
  } catch {
    return null;
  }
}
async function startRecord(job: RecordJob, recorder: string, headless: boolean): Promise<void> {
  if (live || !engine) return;
  const e = engine, s = store;
  live = 'starting';
  send({ type: 'record', state: 'start', what: job.kind === 'script' ? `npm run ${job.name}` : job.kind === 'file' ? job.file : job.url.replace(/[?#].*$/, '') });
  try {
    const l = await record({
      root: e.root, graph: e.graph, job, recorder, headless, source: (f) => e.source(f),
      onStep: ({ at, ids }) => send({ type: 'record', state: 'step', at, ids }),
      onOutput: (text) => send({ type: 'record', state: 'output', text }),
      onDone: (recording, code) => {
        live = null;
        s?.setMeta('recording', JSON.stringify(recording));
        send({ type: 'record', state: 'done', recording, code });
      },
    });
    if (live) live = l;
  } catch (x) {
    live = null;
    send({ type: 'record', state: 'failed', message: x instanceof Error ? x.message.split('\n')[0]! : String(x) });
  }
}
const stopRecord = (): void => void (live && live !== 'starting' && live.stop());

function follow(root: string, repo = ''): void {
  const watcher = watch(path.join(root, repo), { recursive: true }, (event, name) => {
    if (name === null) rescan = true; // bildirim kuyruğu taştı
    else {
      const f = (repo && repo + '/') + name.replace(/\\/g, '/');
      if (/(?:^|\/)(?:\.git|node_modules)(?:\/|$)/.test(f)) return;
      if (isShown(f)) changed.add(f);
      else if (event === 'rename' && !/\.[^/]+$/.test(f)) rescan = true; // klasör eklendi, taşındı ya da silindi
      else if (f.endsWith('.gitignore')) rescan = true;
      else return;
    }
    touched();
  });
  watcher.on('error', (e) => send({ type: 'failed', message: e.message }));
  watchers.push(watcher);
}

async function scoreAll(j: ScoreJob): Promise<void> {
  try {
    for await (const p of scoreHistory(j.root, SCORES, { createCompiler: (root, groups) => createCompiler7(root, groups, j.compiler), exclude: j.exclude }, j.have)) send({ type: 'score', state: 'point', hash: p.hash, score: p.score, done: p.done, total: p.total });
    send({ type: 'score', state: 'done' });
  } catch (e) {
    send({ type: 'score', state: 'failed', message: e instanceof Error ? e.message.split('\n')[0]! : String(e) });
  }
}

async function compareAll(j: CompareJob): Promise<void> {
  try {
    const result = await compare(j.root, j.a, j.b, { createCompiler: (root, groups) => createCompiler7(root, groups, j.compiler), exclude: j.exclude, onStep: (done, total) => send({ type: 'compare', state: 'step', done, total }) });
    send({ type: 'compare', state: 'done', result });
  } catch (e) {
    send({ type: 'compare', state: 'failed', message: e instanceof Error ? e.message.split('\n')[0]! : String(e) });
  }
}

port.on('message', ({ data }: { data: ToWorker | ScoreJob | CompareJob }) => {
  if (data.type === 'compare') return void compareAll(data);
  if (data.type === 'scores') return void scoreAll(data);
  if (data.type === 'keepScore') return store && keepScores(store, exclude, { ...keptScores(store, exclude), [data.hash]: data.score });
  if (data.type === 'source') return send({ type: 'reply', id: data.id, value: engine?.source(data.file) ?? null });
  if (data.type === 'clearImpacts') return store?.clearImpacts();
  if (data.type === 'keep') return store?.setMeta('ui', JSON.stringify(data.kept));
  if (data.type === 'setFixes') {
    store?.setMeta('links', JSON.stringify(data.fixes));
    // Kayıtlarla aynı sıraya girer; süren hesap yarıda değişmez.
    return run(async () => engine?.graph.fix(data.fixes));
  }
  if (data.type === 'stopTests') return stopTests(), stopRecord();
  if (data.type === 'stopRecord') return stopRecord();
  if (data.type === 'record') return void startRecord(data.job, data.recorder, data.hidden);
  if (data.type === 'runTests') return void runTests(data.files);
  if (data.type === 'query') {
    const { id, name, args } = data, past = PAST[name];
    if (past && engine) {
      const e = engine;
      // Geçmiş tek bir repoya aittir; ortak klasör başka bir git deposunun içinde olabilir, ona bakılmaz.
      return void (e.repos ? Promise.reject(new Error('multi')) : past(e, args)).then((ok) => ({ ok }), (x: unknown) => ({ error: x instanceof Error ? x.message.split('\n')[0]! : String(x) })).then((value) => send({ type: 'reply', id, value }));
    }
    // Kayıtla aynı sıraya girer; yarım kalmış bir harita sorgulanmaz.
    queue = queue.then(async () => send({ type: 'reply', id, value: await query(name, args).then((ok) => ({ ok }), (e: unknown) => ({ error: e instanceof Error ? e.message.split('\n')[0]! : String(e) })) }));
    return;
  }
  run(async () => {
    for (const w of watchers.splice(0)) w.close();
    engine?.close();
    engine = null;
    const t = performance.now();
    let scanned = false;
    store = new Store(data.db);
    exclude = data.exclude;
    engine = await Engine.open(data.root, {
      createCompiler: (root, groups) => createCompiler7(root, groups, data.compiler),
      store,
      exclude: data.exclude,
      ...(data.repos ? { repos: data.repos } : {}),
      onProgress: (p) => {
        scanned ||= p.stage !== 'list';
        send({ type: 'progress', ...p });
      },
    });
    send({ type: 'opened', path: data.root, name: data.name, files: [...engine.graph.results.values()].map(slim), impacts: store.impacts(), fixes: store.fixes(), kept: kept(store), ms: Math.round(performance.now() - t), cached: !scanned });
    for (const r of data.repos ?? ['']) follow(data.root, r);
    // Önbellekten açıldıysa derleyici şimdi ısınır; ilk kayıt beklemez.
    setTimeout(() => run(async () => engine?.warm()), 300);
  });
});
