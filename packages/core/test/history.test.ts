import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { audit, createCompiler7, Engine, evolution, rules, scoreAt, scoreHistory, timeline, together } from '../src/index.ts';
import { copies } from '../src/copies.ts';
import { lex, todosIn } from '../src/lex.ts';
import { glob, readRules } from '../src/rules.ts';

const dirs: string[] = [], open: Engine[] = [];
afterAll(() => {
  open.forEach((e) => e.close());
  dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
});
const write = (d: string, files: Record<string, string | null>): void => {
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
    if (t === null) rmSync(path.join(d, f));
    else writeFileSync(path.join(d, f), t);
  }
};
const git = (d: string, ...a: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: d, encoding: 'utf8', stdio: 'pipe' });
const make = (...steps: Record<string, string | null>[]): string => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-test-'));
  dirs.push(d);
  git(d, 'init', '-q');
  steps.forEach((s, i) => (write(d, s), git(d, 'add', '-A'), git(d, 'commit', '-qm', `adım ${i + 1}`)));
  return d;
};
const engine = async (d: string): Promise<Engine> => {
  const e = await Engine.open(d, { createCompiler: createCompiler7 });
  open.push(e);
  return e;
};
const topla = (ad: string, x = 'toplam'): string => `export function ${ad}(liste: number[], oran: number): number {
  let ${x} = 0;
  for (const deger of liste) {
    if (deger < 0) continue;
    const vergi = deger * oran;
    ${x} += deger + vergi;
    if (${x} > 1000) {
      ${x} = Math.min(${x}, 5000);
    }
  }
  return Math.round(${x} * 100) / 100;
}
`;

test('sözcükler: yorum, metin ve düzenli ifade ayrılır', () => {
  const l = lex('a.ts', "// TODO(ali): böl\nconst a = 'TODO: değil', r = /[/'\"]+/g; /* x\n * FIXME kır */\nconst b = a / 2 / 3;\n");
  expect(todosIn('a.ts', l)).toEqual([{ file: 'a.ts', line: 1, tag: 'TODO', text: 'böl' }, { file: 'a.ts', line: 3, tag: 'FIXME', text: 'kır' }]);
  expect(l.text.join(' ')).toBe('const a = " , r = " ; const b = a / 0 / 0 ;');
  expect(todosIn('a.py', lex('a.py', '# FIXME: x\ns = """ # TODO y """\n')).map((t) => t.text)).toEqual(['x']);
  expect(todosIn('a.go', lex('a.go', '// yapılacak TODOS\n// HACK\n')).map((t) => t.tag)).toEqual(['HACK']);
});

test('kopya kod: birebir, adları değişmiş ve birbirine benzemeyen', () => {
  const find = (files: Record<string, string>): ReturnType<typeof copies> => copies(new Map(Object.entries(files).map(([f, t]) => [f, lex(f, t)])));
  const same = find({ 'a.ts': topla('topla'), 'b.ts': `const once = 1;\n${topla('topla')}`, 'c.ts': 'export const c = [1, 2, 3];\n' });
  expect(same).toHaveLength(1);
  expect(same[0]).toMatchObject({ certain: true, places: [{ file: 'a.ts', line: 1, endLine: 12 }, { file: 'b.ts', line: 2, endLine: 13 }] });
  const near = find({ 'a.ts': topla('topla'), 'b.ts': topla('hesapla', 'sonuc') });
  expect(near.map((c) => [c.certain, c.places.length])).toEqual([[false, 2]]);
  expect(find({ 'a.ts': topla('topla'), 'b.ts': topla('topla'), 'c.ts': topla('topla') }).map((c) => c.places.length)).toEqual([3]);
  // Uzun veri listeleri kopya sayılmaz.
  const list = `export const L = [\n${Array.from({ length: 40 }, (_, i) => `  { ad: 'x${i}', no: ${i} },`).join('\n')}\n];\n`;
  expect(find({ 'a.ts': list, 'b.ts': list.replaceAll('ad', 'isim') })).toEqual([]);
});

test('mimari kurallar', async () => {
  expect([glob('src/ui/**').test('src/ui/a/b.ts'), glob('src/*.ts').test('src/a/b.ts'), glob('**/*.{ts,js}').test('a.js'), glob('src/ui/').test('src/ui/x.ts')]).toEqual([true, false, true, true]);
  expect(readRules('{').error).toBeTruthy();
  expect(readRules('{"rules":[{"from":"a"}]}').error).toContain('[0]');
  const d = make({
    'src/db/baglan.ts': 'export interface Satir { id: number }\nexport function sorgu(): Satir[] { return []; }\n',
    'src/api/liste.ts': "import { sorgu } from '../db/baglan.ts';\nexport const liste = () => sorgu();\n",
    'src/ui/ekran.ts': "import pg from 'pg';\nimport { sorgu } from '../db/baglan.ts';\nimport { liste } from '../api/liste.ts';\nexport function ciz(): void { sorgu(); liste(); pg; }\n",
    'src/ui/tur.ts': "import type { Satir } from '../db/baglan.ts';\nexport function yaz(s: Satir): number { return s.id; }\n",
    'fnatlas.rules.json': '{"rules":[{"name":"Arayüz veritabanına erişemez","from":"src/ui/**","to":["src/db/**","package:pg"]}]}',
  });
  const e = await engine(d), r = rules(e);
  expect(r).toMatchObject({ exists: true, error: null, rules: [{ name: 'Arayüz veritabanına erişemez', count: 2 }] });
  expect(r.violations.map((v) => [v.from, v.to, v.line, v.certain])).toEqual([['src/ui/ekran.ts#ciz', 'src/db/baglan.ts#sorgu', 4, true], ['src/ui/ekran.ts', 'paket:pg', 1, true]]);
});

test('npm paketleri: kullanılan, adı geçen, kullanılmayan, eksik', async () => {
  const d = make({
    'package.json': JSON.stringify({ scripts: { build: 'esbuild src/a.ts' }, dependencies: { express: '1', '@a/b': '1', bos: '1' }, devDependencies: { esbuild: '1', '@types/express': '1' } }),
    'src/a.ts': "import express from 'express';\nimport { x } from '@a/b/alt';\nimport fs from 'node:fs';\nimport eksik from 'eksik-paket';\n// import y from 'yorumda';\nexport const a = [express, x, fs, eksik];\n",
  });
  const p = audit(await engine(d)).packs;
  expect(Object.fromEntries(p.packs.map((x) => [x.name, x.state]))).toEqual({ express: 'imported', '@a/b': 'imported', bos: 'unused', esbuild: 'mentioned', '@types/express': 'mentioned' });
  expect(p.missing).toEqual([{ name: 'eksik-paket', users: ['src/a.ts'] }]);
});

test('zaman çubuğu ve birlikte değişen dosyalar', async () => {
  const d = make({ 'a.ts': 'export const a = 1;\n', '.env': 'X=1' }, { 'b.ts': 'export const b = 1;\n' }, { 'a.ts': 'export const a = 2;\n', 'b.ts': 'export const b = 2;\n' }, { 'a.ts': 'export const a = 3;\n', 'b.ts': 'export const b = 3;\n', 'c.ts': 'export const c = 1;\n' }, { 'a.ts': 'export const a = 4;\n', 'b.ts': 'export const b = 4;\n', 'c.ts': null });
  const t = await timeline(d);
  expect([t.total, t.points.map((p) => p.files)]).toEqual([5, [1, 2, 2, 3, 2]]);
  expect(Object.keys(t.files).sort()).toEqual(['a.ts', 'b.ts', 'c.ts']);
  expect(t.files['c.ts']).toEqual([[3, 20], [4, 0]]);
  expect((await timeline(d, 2)).points.map((p) => p.nth)).toEqual([1, 5]);
  expect(await together(d, () => true)).toEqual([{ a: 'a.ts', b: 'b.ts', n: 3, na: 4, nb: 4 }]);
  git(d, 'mv', 'b.ts', 'yeni.ts');
  git(d, 'commit', '-qm', 'taşı');
  expect(await together(d, (f) => f !== 'b.ts')).toMatchObject([{ a: 'a.ts', b: 'yeni.ts', n: 3 }]);
});

test('fonksiyonun geçmişi: satır kayması, ad değişimi ve başka dosyaya taşıma', async () => {
  const d = make(
    { 'a.ts': `export const z = 1;\n${topla('topla')}` },
    { 'a.ts': `export const z = 1;\n${topla('topla').replace('5000', '9000')}` },
    { 'a.ts': `export const z = 1;\nexport const y = 2;\n${topla('hesapla').replace('5000', '9000')}` },
    { 'a.ts': 'export const z = 1;\nexport const y = 2;\n', 'b.ts': topla('hesapla').replace('5000', '9000') },
    { 'b.ts': topla('hesapla').replace('5000', '9999') },
  );
  const e = await engine(d), h = await evolution(e, 'b.ts#hesapla');
  expect(h.map((r) => r.subject)).toEqual(['adım 5', 'adım 4', 'adım 3', 'adım 2', 'adım 1']);
  expect(h[1]!.movedFrom).toEqual({ file: 'a.ts', name: 'hesapla', certain: false });
  expect(h[0]!.diff).toContain('+      toplam = Math.min(toplam, 9999);');
});

test('sağlık puanı aynı commit için her çalıştırmada aynı', async () => {
  const zor = `export function zor(x: number): number {\n${Array.from({ length: 20 }, (_, i) => `  if (x === ${i}) return ${i} * 2;`).join('\n')}\n  return 0;\n}\n`;
  const d = make({ 'src/a.ts': topla('topla') }, { 'src/b.ts': topla('topla'), 'src/zor.ts': zor }), opt = { createCompiler: createCompiler7 };
  const all: unknown[] = [];
  for await (const s of scoreHistory(d, 10, opt)) all.push(s.score);
  expect(all).toHaveLength(2);
  const head = git(d, 'rev-parse', 'HEAD').trim(), again = await scoreAt(d, head, opt);
  expect(again).toEqual(all[1]);
  const live = audit(await engine(d)).score!;
  expect(live).toEqual(again);
  // 100 - test yok (20) - kopya - karmaşık
  expect(live.parts.map((p) => [p.key, p.bad > 0])).toEqual([['complex', true], ['tests', true], ['copies', true], ['cycles', false], ['big', false]]);
  expect(live.value).toBe(Math.round(100 - live.parts.reduce((n, p) => n + p.lost, 0)));
  expect((all[0] as { value: number }).value).toBe(80);
  // Kaydedilmemiş değişiklik commit'in puanını değiştirmez.
  write(d, { 'src/c.ts': zor });
  expect(await scoreAt(d, head, opt)).toEqual(again);
});
