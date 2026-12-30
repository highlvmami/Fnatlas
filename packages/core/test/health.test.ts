import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { createCompiler7, cycles, Engine, risk, testedBy, testRuns, unused } from '../src/index.ts';

const dirs: string[] = [], open: Engine[] = [];
afterAll(() => {
  open.forEach((e) => e.close());
  dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
});
const write = (d: string, f: string, t: string): void => {
  mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
  writeFileSync(path.join(d, f), t);
};
const repo = (files: Record<string, string>): string => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-test-'));
  dirs.push(d);
  for (const [f, t] of Object.entries(files)) write(d, f, t);
  return d;
};
const engine = async (d: string): Promise<Engine> => {
  const e = await Engine.open(d, { createCompiler: createCompiler7 });
  open.push(e);
  return e;
};
const git = (d: string, ...a: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: d, encoding: 'utf8', stdio: 'pipe' });
const commit = (d: string): void => void (git(d, 'init', '-q'), git(d, 'add', '-A'), git(d, 'commit', '-qm', 'x'));

const app = {
  'package.json': '{"name":"a","scripts":{"start":"node src/main.ts","test":"node --test"}}',
  'src/main.ts': "import { kaydet } from './kayit.ts';\nimport './rota.ts';\nkaydet('a', 1);\n",
  'src/kayit.ts': 'export function kaydet(ad: string, yas: number): string {\n  return bicim(ad) + yas;\n}\nfunction bicim(ad: string): string { return ad.trim(); }\nexport function bosta(): number { return yardim(); }\nfunction yardim(): number { return 1; }\n',
  'src/rota.ts': "import { kaydet } from './kayit.ts';\nexport function rota(): string { return kaydet('b', 2); }\nconsole.log(rota());\n",
  'src/yetim.ts': 'export const x = 1;\n',
  'test/kayit.test.ts': "import { test } from 'node:test';\nimport { kaydet } from '../src/kayit.ts';\ntest('kaydet', () => { kaydet('a', 1); });\n",
};

test('kullanılmayan kod ve dosyalar', async () => {
  const d = repo(app), e = await engine(d);
  expect(unused(d, e.graph, (f) => e.source(f)).map((u) => `${u.id} ${u.why}`).sort()).toEqual(['src/kayit.ts#bosta never', 'src/kayit.ts#yardim dead', 'src/yetim.ts file']);
});
test('dışa açık paketin yeniden dışa verdikleri kullanılıyor sayılır', async () => {
  const d = repo({ 'package.json': '{"name":"k","main":"index.js"}', 'index.js': "export { a } from './a.js';\nexport * from './b.js';\n", 'a.js': 'export function a() {}\nfunction gizli() {}\n', 'b.js': 'export const b = () => 1;\n' });
  const e = await engine(d);
  expect(unused(d, e.graph, (f) => e.source(f)).map((u) => u.id)).toEqual(['a.js#gizli']);
});
test('testten ulaşılan kod', async () => {
  const e = await engine(repo(app));
  const t = testedBy(e.graph);
  expect(['src/kayit.ts#kaydet', 'src/kayit.ts#bicim', 'src/kayit.ts#bosta', 'src/rota.ts#rota'].map((x) => t.has(x))).toEqual([true, true, false, false]);
});
test('döngüsel bağımlılık; yalnızca tür alan içe aktarma sayılmaz', async () => {
  const e = await engine(repo({
    'a.ts': "import { b } from './b.ts';\nexport const a = () => b();\n", 'b.ts': "import { c } from './c.ts';\nexport const b = () => c();\n", 'c.ts': "import { a } from './a.ts';\nexport const c = () => a();\n",
    'd.ts': "import type { E } from './e.ts';\nexport type D = E | 1;\n", 'e.ts': "import type { D } from './d.ts';\nexport type E = D | 2;\n",
  }));
  expect(cycles(e.graph).map((c) => c.files)).toEqual([['a.ts', 'b.ts', 'c.ts']]);
});
test('karmaşıklık ve imza', async () => {
  const e = await engine(repo({ 'a.ts': 'export function f(a: number, b = 1, ...c: number[]) {\n  if (a && b) return 1;\n  for (const x of c) { if (x) return a ? 1 : 2; }\n  return [1].map((y) => y || 2);\n}\n' }));
  expect(e.graph.symbols.get('a.ts#f')).toMatchObject({ complexity: 7, params: { min: 1, max: null }, exported: true });
});
test('kaydedince kırılan çağrılar', async () => {
  const d = repo(app), e = await engine(d);
  write(d, 'src/kayit.ts', app['src/kayit.ts'].replace('yas: number)', 'yas: number, sehir: string)'));
  const { impact } = await e.apply(['src/kayit.ts']);
  expect(impact!.broken!.map((b) => [b.id, b.line, b.reason, b.certain]).sort()).toEqual([['src/main.ts', 3, 'few', true], ['src/rota.ts#rota', 2, 'few', true], ["test/kayit.test.ts#test('kaydet')", 3, 'few', true]]);
  write(d, 'src/kayit.ts', app['src/kayit.ts'].replace(/kaydet/g, 'sakla'));
  const next = (await e.apply(['src/kayit.ts'])).impact!;
  expect(next.broken!.map((b) => [b.id, b.line, b.reason, b.certain]).sort()).toEqual([['src/main.ts', 3, 'removed', true], ['src/rota.ts#rota', 2, 'removed', true], ["test/kayit.test.ts#test('kaydet')", 3, 'removed', true]]);
});
test('commit öncesi risk özeti', async () => {
  const d = repo(app);
  commit(d);
  const e = await engine(d);
  expect(await risk(e)).toMatchObject({ level: 'none', files: [], changed: [] });
  write(d, 'src/kayit.ts', '// yorum\n' + app['src/kayit.ts'].replace('ad.trim()', 'ad.trim().toUpperCase()').replace('return 1;', 'return 2;'));
  write(d, 'src/yeni.ts', 'export function yeni() { return 1; }\n');
  write(d, '.env', 'GIZLI=1\n');
  unlinkSync(path.join(d, 'src/yetim.ts'));
  await e.apply(['src/kayit.ts', 'src/yeni.ts', 'src/yetim.ts']);
  const r = await risk(e);
  expect(r.files.map((f) => `${f.status} ${f.path}`)).toEqual(['changed src/kayit.ts', 'added src/yeni.ts', 'removed src/yetim.ts']);
  expect(r.changed.filter((c) => c.id.startsWith('src/kayit.ts')).map((c) => c.id).sort()).toEqual(['src/kayit.ts#bicim', 'src/kayit.ts#yardim']);
  expect(r.untested.sort()).toEqual(['src/kayit.ts#yardim', 'src/yeni.ts#yeni']);
  expect(r.tests).toEqual([{ file: 'test/kayit.test.ts', certain: true }]);
  expect([r.level, r.why]).toEqual(['medium', ['untested']]);
  // Aynı anda çalışan başka testlerin klasörleri kısa süre görünebilir.
  await expect.poll(() => readdirSync(os.tmpdir()).filter((x) => x.startsWith('fnatlas-eski-')), { timeout: 8000 }).toEqual([]);
  await expect(risk(e, '--output=x')).rejects.toThrow();
});
test('commit’i olmayan repo', async () => {
  const d = repo(app);
  git(d, 'init', '-q');
  const r = await risk(await engine(d));
  expect(r.files.every((f) => f.status === 'added')).toBe(true);
});
test('test çalıştırıcı bulunur, bilinmeyen söylenir', () => {
  const d = repo({ ...app, 'alt/package.json': '{"scripts":{"test":"vitest run"}}', 'alt/a.test.ts': '', 'alt/node_modules/vitest/vitest.mjs': '' });
  const { runs, unknown } = testRuns(d, ['test/kayit.test.ts', 'alt/a.test.ts']);
  expect(unknown).toEqual([]);
  expect(runs.map((r) => [r.runner, r.cwd, r.args.at(-1)])).toEqual([['node', '.', 'test/kayit.test.ts'], ['vitest', 'alt', 'a.test.ts']]);
});

test('başka dosyaya taşınıp yeniden dışa verilen tanım kırılmış sayılmaz', async () => {
  const d = repo({ 'a.ts': 'export const sil = () => 1;\nexport const kal = () => 2;\n', 'b.ts': 'export const eski = 1;\n', 'index.ts': "export { sil, kal } from './a.ts';\nexport { eski } from './b.ts';\n", 'main.ts': "import { sil } from './index.ts';\nsil();\n" });
  commit(d);
  write(d, 'a.ts', 'export const kal = () => 2;\n');
  write(d, 'b.ts', 'export const eski = 1;\nexport const sil = () => 1;\n');
  write(d, 'index.ts', "export { kal } from './a.ts';\nexport { eski, sil } from './b.ts';\n");
  expect((await risk(await engine(d))).broken).toEqual([]);
});
