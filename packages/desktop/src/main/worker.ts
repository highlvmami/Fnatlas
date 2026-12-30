import { watch, type FSWatcher } from 'node:fs';
import { createCompiler7, Engine, isShown, Store, type FileResult } from '@fnatlas/core';
import type { AppEvent } from '../api.ts';

/** Çözümleme arayüzden ayrı bir süreçte yapılır; büyük repoda bile pencere donmaz. */
export type ToWorker = { type: 'open'; root: string; name: string; db: string; exclude: string[]; compiler: string } | { type: 'source'; id: number; file: string } | { type: 'clearImpacts' };
export type FromWorker = AppEvent | { type: 'reply'; id: number; value: string | null };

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
    send({ type: 'opened', path: data.root, name: data.name, files: [...engine.graph.results.values()].map(slim), impacts: store.impacts(), ms: Math.round(performance.now() - t), cached: !scanned });
    follow(data.root);
    // Önbellekten açıldıysa derleyici şimdi ısınır; ilk kayıt beklemez.
    setTimeout(() => run(async () => engine?.warm()), 300);
  });
});
