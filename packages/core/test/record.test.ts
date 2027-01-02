import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createCompiler7 } from '../src/compiler7.ts';
import { Engine } from '../src/engine.ts';
import { localUrl, record, scripts, type Recording, type RecordJob } from '../src/record.ts';
import { mappings } from '../src/tap.ts';

let dir = '', engine: Engine, recorder = '';
const write = (f: string, t: string): void => {
  mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
  writeFileSync(path.join(dir, f), t);
};
beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'fnatlas kayıt-')); // boşluk ve Türkçe harf de denenir
  write('package.json', JSON.stringify({ type: 'module', scripts: { start: 'node src/main.ts', 'kötü & ad': 'x' } }));
  write('src/main.ts', `import { is } from './is.ts';\ninterface Gizli { parola: string }\nconst g: Gizli = { parola: 'cok-gizli-deger' };\nfunction hic() { return g; }\nfor (let i = 0; i < 300; i++) is(i, g.parola);\nsetTimeout(() => { is(1, 'x'); console.log('bitti'); }, 250);\nexport { hic };\n`);
  write('src/is.ts', `export function is(n: number, _p: string): number {\n  return agir(n);\n}\nconst agir = (n: number): number => {\n  let t = 0;\n  for (let k = 0; k < 20000; k++) t += Math.sqrt(k + n);\n  return t;\n};\n`);
  write('web/index.html', `<button id="b">x</button><script type="module" src="app.js"></script>`);
  write('web/app.js', `import { yaz } from './yaz.js';\nexport function bas() {\n  yaz('a');\n}\nfor (let i = 0; i < 7; i++) bas();\n`);
  write('web/yaz.js', `export function yaz(x) {\n  return x + location.search;\n}\n`);
  recorder = path.join(dir, 'node_modules', 'recorder.mjs');
  await build({ entryPoints: [path.resolve(import.meta.dirname, '../src/recorder.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node20', outfile: recorder });
  write('paket/kaynak.ts', `type X = number;\n\nexport const kare = (n: X): X => {\n  return n * n;\n};\nfor (let i = 0; i < 9; i++) kare(i);\n`);
  await build({ entryPoints: [path.join(dir, 'paket/kaynak.ts')], bundle: true, format: 'esm', sourcemap: 'linked', outfile: path.join(dir, 'cikti.js'), banner: { js: '// bir\n// iki' } });
  engine = await Engine.open(dir, { createCompiler: createCompiler7 });
}, 60_000);
afterAll(() => {
  engine.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
const go = (job: RecordJob, stopAfter = 0): Promise<{ r: Recording; code: number | null; out: string; steps: number }> =>
  new Promise((ok, no) => {
    let out = '', steps = 0;
    record({ root: dir, graph: engine.graph, job, recorder, headless: true, source: (f) => engine.source(f), onStep: () => steps++, onOutput: (t) => (out += t), onDone: (r, code) => ok({ r, code, out, steps }) })
      .then((live) => stopAfter && setTimeout(live.stop, stopAfter), no);
  });

test('npm betiği: sayılar tam, değerler kayda girmez', async () => {
  const { r, code, out, steps } = await go({ kind: 'script', dir: '.', name: 'start' });
  expect(code).toBe(0);
  expect(out).toContain('bitti');
  expect(r.places['src/is.ts#is']!.n).toBe(301);
  expect(r.places['src/is.ts#agir']!.n).toBe(301);
  expect(r.places['src/is.ts#agir']!.ms).toBeGreaterThan(1);
  expect(r.places['src/main.ts#hic']).toBeUndefined();
  expect(r.calls.map((c) => `${c.from} ${c.to}`)).toContain('src/is.ts#is src/is.ts#agir');
  expect(steps).toBeGreaterThanOrEqual(2);
  expect(JSON.stringify(r)).not.toContain('gizli');
}, 30_000);
test('tarayıcı: yerel sayfadaki fonksiyonlar, adres parametresi saklanmaz', async () => {
  const server = http.createServer((q, s) => {
    const f = new URL(q.url!, 'http://x').pathname.replace(/^\/$/, '/index.html');
    try {
      const body = readFileSync(path.join(dir, 'web', f));
      s.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }).end(body);
    } catch {
      s.writeHead(404).end();
    }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const { r, code } = await go({ kind: 'page', url: `http://127.0.0.1:${(server.address() as { port: number }).port}/?jeton=gizli` }, 2500);
    expect(code).toBeNull();
    expect(r.places['web/app.js#bas']?.n).toBe(7);
    expect(r.places['web/yaz.js#yaz']?.n).toBe(7);
    expect(JSON.stringify(r)).not.toContain('gizli');
  } finally {
    server.close();
  }
}, 40_000);
test('derlenmiş dosya kaynak haritasıyla asıl koda bağlanır', async () => {
  const { r } = await go({ kind: 'file', file: 'cikti.js' });
  expect(r.places['paket/kaynak.ts#kare']?.n).toBe(9);
  expect(Object.keys(r.places).filter((x) => x.startsWith('cikti.js'))).toEqual([]);
}, 30_000);
test('yalnızca bilinen işler başlar', async () => {
  expect(scripts(dir, engine.graph).map((s) => s.name)).toEqual(['start']);
  for (const job of [{ kind: 'script', dir: '.', name: 'start & calc' }, { kind: 'script', dir: '..', name: 'start' }, { kind: 'file', file: '../x.js' }, { kind: 'file', file: 'package.json' }, { kind: 'page', url: 'https://example.com' }] as RecordJob[]) await expect(go(job)).rejects.toThrow();
  expect(['localhost:3000', 'http://127.0.0.1:5173/a', 'app.localhost'].map((u) => !!localUrl(u))).toEqual([true, true, true]);
  expect(['http://localhost.kotu.com', 'file:///c:/x', 'http://a:b@localhost', 'http://localhost@kotu.com'].map((u) => !!localUrl(u))).toEqual([false, false, false, false]);
});
test('kaynak haritası çözülür', () => {
  expect(mappings('AAAA,IAAI;AACA;;CADA')).toEqual([[[0, 0, 0], [4, 0, 0]], [[0, 0, 1]], [], [[1, 0, 0]]]);
});
