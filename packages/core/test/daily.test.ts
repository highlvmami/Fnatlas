import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { coverage, covered, createCompiler7, Engine, parseLcov, Store, trace } from '../src/index.ts';

const dir = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-test-')), repo = path.join(dir, 'repo');
const FILES: Record<string, string> = {
  'src/a.js': "import { b } from './b.js';\nexport function a() {\n  return b();\n}\n",
  'src/b.js': 'export function b() {\n  throw new Error();\n}\n\nexport function bos() {}\n',
  'public/js/app.js': 'function tikla() {\n  yok();\n}\n',
  'x/index.js': 'export const x = 1;\n',
  'y/index.js': 'export const y = 1;\n',
};
let e: Engine;
beforeAll(async () => {
  for (const [f, t] of Object.entries(FILES)) (mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }), writeFileSync(path.join(repo, f), t));
  e = await Engine.open(repo, { createCompiler: createCompiler7 });
});
afterAll(() => (e.close(), rmSync(dir, { recursive: true, force: true })));
const ids = (text: string): unknown[] => trace(e.graph, text, repo).map((f) => [f.id, f.certain]);

test('Node hata çıktısı', () => {
  const w = (f: string): string => path.join(repo, f);
  expect(ids(`Error: x\n    at b (${w('src/b.js')}:2:9)\n    at Object.a (file:///${w('src/a.js').replace(/\\/g, '/')}:3:10)\n    at node:internal/main:1:1\n    at async ${w('src/a.js')}:1:1`)).toEqual([['src/b.js#b', true], ['src/a.js#a', true], ['src/a.js', true]]);
});
test('tarayıcı, webpack ve başka bilgisayarın yolu olası sayılır', () => {
  expect(ids('    at tikla (http://localhost:3000/js/app.js?v=3:2:3)')).toEqual([['public/js/app.js#tikla', false]]);
  expect(ids('at a (app://ui/src/a.js:3:1)')).toEqual([['src/a.js#a', true]]);
  expect(ids('b@webpack-internal:///./src/b.js:2:9')).toEqual([['src/b.js#b', true]]);
  expect(ids('at a (/home/ali/proje/src/a.js:3:1)')).toEqual([['src/a.js#a', false]]);
});
test('satırı kaymış fonksiyon adından bulunur, belirsiz dosya uydurulmaz', () => {
  expect(ids(`at bos (${path.join(repo, 'src/b.js')}:2:1)`)).toEqual([['src/b.js#bos', false]]);
  expect(ids('at y (/baska/index.js:1:1)')).toEqual([[null, false]]);
  expect(ids(`at c (${path.join(repo, 'node_modules/k/src/b.js')}:2:1)`)).toEqual([[null, false]]);
  expect(ids('düz yazı, saat 12:30')).toEqual([]);
});
test('Python sırası: hatanın çıktığı yer başa gelir', () => {
  const f = trace(e.graph, 'Traceback:\n  File "/a/bir.py", line 1, in <module>\n  File "/a/iki.py", line 2, in g');
  expect(f.map((x) => x.line)).toEqual([2, 1]);
});
test('elle ekleme ve gizleme etkiyi değiştirir ve saklanır', async () => {
  const file = path.join(dir, 'c.db'), store = new Store(file);
  store.setMeta('links', JSON.stringify([{ from: 'src/a.js#a', to: 'src/b.js#b', do: 'hide' }, { from: 'public/js/app.js#tikla', to: 'src/b.js#b', do: 'add' }, { from: 'silinmis.js', to: 'src/b.js#b', do: 'add' }, { bozuk: 1 }]));
  const x = await Engine.open(repo, { createCompiler: createCompiler7, store });
  expect(x.graph.impact(['src/b.js#b']).map((i) => i.id)).toEqual(['src/b.js#b', 'public/js/app.js#tikla']);
  expect(x.graph.usedBy('src/b.js#b')[0]!.reason).toBe('manual');
  x.graph.fix([]);
  expect(x.graph.impact(['src/b.js#b']).map((i) => i.id)).toContain('src/a.js#a');
  x.close();
});
test('lcov', () => {
  const c = parseLcov('SF:src/b.js\nDA:1,1\nDA:2,0\nend_of_record\nSF:yok.js\nDA:1,1\n', (f) => (f in FILES ? f : null));
  expect(c).toEqual({ 'src/b.js': [[1, 1], [2, 0]] });
  expect(covered(c['src/b.js'], 1, 3)).toBe(0.5);
  expect(covered(c['src/b.js'], 5, 5)).toBe(null);
});
test('hazır rapor bulunur; rapordan sonra değişen dosya gösterilmez', async () => {
  expect(await coverage(repo, e.graph)).toBe(null);
  mkdirSync(path.join(repo, 'coverage'), { recursive: true });
  const at = path.join(repo, 'coverage/lcov.info');
  writeFileSync(at, `SF:${path.join(repo, 'src/a.js')}\nDA:3,2\nend_of_record\nSF:src/b.js\nDA:2,1\nend_of_record\n`);
  utimesSync(path.join(repo, 'src/a.js'), 1e9, 1e9);
  utimesSync(at, 1.1e9, 1.1e9);
  const c = await coverage(repo, e.graph);
  expect(c!.files).toEqual({ 'src/a.js': [[3, 2]] });
  expect(c!.stale).toEqual(['src/b.js']);
});
