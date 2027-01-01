import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { branches, compare, createCompiler7, drop, Engine } from '../src/index.ts';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const git = (d: string, ...a: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: d, encoding: 'utf8', stdio: 'pipe' });
const write = (d: string, files: Record<string, string | null>): void => {
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
    if (t === null) rmSync(path.join(d, f));
    else writeFileSync(path.join(d, f), t);
  }
};
const folder = (files: Record<string, string>): string => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-test-'));
  dirs.push(d);
  write(d, files);
  return d;
};
const save = (d: string, files: Record<string, string | null>, name: string): void => (write(d, files), git(d, 'add', '-A'), void git(d, 'commit', '-qm', name));

test('"silsem ne olur?" kullananları ve yalnız kalanları bulur', async () => {
  const d = folder({
    'src/vergi.ts': 'function yuvarla(x: number): number {\n  return Math.round(x);\n}\nfunction ortak(): number {\n  return 2;\n}\nexport function vergi(x: number): number {\n  return yuvarla(x * ortak());\n}\nexport function baska(): number {\n  return ortak();\n}\n',
    'src/fatura.ts': "import { vergi } from './vergi';\nexport function fatura(x: number): number {\n  return x + vergi(x);\n}\n",
    'src/liste.ts': "import { fatura } from './fatura';\nexport const liste = (a: number[]): number[] => a.map((x) => fatura(x));\n",
    'test/vergi.test.ts': "import { vergi } from '../src/vergi';\ntest('vergi', () => {\n  vergi(1);\n});\n",
  });
  const e = await Engine.open(d, { createCompiler: createCompiler7 });
  try {
    const one = drop(e.graph, 'src/vergi.ts#vergi');
    expect(one.uses.filter((u) => u.file === 'src/fatura.ts')).toEqual([{ id: 'src/fatura.ts#fatura', file: 'src/fatura.ts', line: 3, target: 'src/vergi.ts#vergi', certain: true }]);
    expect(one.items.find((i) => i.id === 'src/liste.ts#liste')).toMatchObject({ depth: 2, certain: true });
    expect(one.lonely).toEqual(['src/vergi.ts#yuvarla']); // ortak() başka yerden de çağrılıyor
    expect(one.tests).toEqual([{ file: 'test/vergi.test.ts', certain: true }]);
    const file = drop(e.graph, 'src/vergi.ts');
    expect(file.gone).toHaveLength(5);
    expect(file.uses.some((u) => u.file === 'src/fatura.ts' && u.line === 1 && u.certain)).toBe(true); // içe aktarma satırı da bozulur
    expect(drop(e.graph, 'src/').uses.every((u) => u.file.startsWith('test/'))).toBe(true);
    expect(drop(e.graph, 'src/liste.ts#liste').uses).toEqual([]);
  } finally {
    e.close();
  }
});

test('iki branch: birleşince kırılacak yerler bulunur, repoya dokunulmaz', async () => {
  const d = folder({});
  git(d, 'init', '-q', '-b', 'ana');
  save(d, {
    'a.ts': 'export function topla(x: number): number {\n  return x;\n}\nexport function eski(): number {\n  return 1;\n}\nexport function ikisi(): number {\n  return 1;\n}\nexport function ayni(): number {\n  return 1;\n}\n',
    'b.ts': "import { topla } from './a';\nexport function b(): number {\n  return topla(1);\n}\n",
  }, 'ilk');
  git(d, 'checkout', '-qb', 'bir');
  save(d, {
    'a.ts': 'export function topla(x: number, y: number): number {\n  return x + y;\n}\nexport function ikisi(): number {\n  return 2;\n}\nexport function ayni(): number {\n  return 9;\n}\n',
    'b.ts': "import { topla } from './a';\nexport function b(): number {\n  return topla(1, 2);\n}\n",
  }, 'imza değişti');
  git(d, 'checkout', '-q', 'ana');
  git(d, 'checkout', '-qb', 'iki');
  save(d, {
    'a.ts': 'export function topla(x: number): number {\n  return x;\n}\nexport function eski(): number {\n  return 1;\n}\nexport function ikisi(): number {\n  return 3;\n}\nexport function ayni(): number {\n  return 9;\n}\n',
    'c.ts': "import { eski, topla } from './a';\nexport function yeni(): number {\n  return topla(5) + eski();\n}\n",
  }, 'yeni kullanım');
  const before = git(d, 'count-objects', '-v'), temp = readdirSync(os.tmpdir()).filter((f) => f.startsWith('fnatlas-an-')).length;
  const r = await compare(d, 'bir', 'iki', { createCompiler: createCompiler7 });
  expect(r.sides.map((s) => [s.name, s.commits, s.files.length])).toEqual([['bir', 1, 2], ['iki', 1, 2]]);
  expect(r.clashes).toEqual([
    { kind: 'gone', id: 'c.ts#yeni', line: 3, target: 'a.ts#eski', side: 1, certain: true },
    { kind: 'call', id: 'c.ts#yeni', line: 3, target: 'a.ts#topla', side: 1, given: 1, params: { min: 2, max: 2 }, certain: true },
    { kind: 'same', id: 'a.ts#ikisi', line: 7, target: 'a.ts#ikisi', side: 1, certain: true },
  ]);
  expect(r.sides[0].broken).toEqual([]); // kendi içinde tutarlı
  const back = await compare(d, 'iki', 'bir', { createCompiler: createCompiler7 });
  expect(back.clashes.map((c) => [c.kind, c.side])).toEqual([['gone', 0], ['call', 0], ['same', 1]]);
  expect(git(d, 'count-objects', '-v')).toBe(before);
  expect(git(d, 'status', '--porcelain')).toBe('');
  expect(readdirSync(os.tmpdir()).filter((f) => f.startsWith('fnatlas-an-'))).toHaveLength(temp);
  const list = await branches(d);
  expect(list.current).toBe('iki');
  expect(list.list.map((x) => x.name).sort()).toEqual(['ana', 'bir', 'iki']);
  await expect(compare(d, 'bir', 'yok', { createCompiler: createCompiler7 })).rejects.toThrow('yok bulunamadı');
});
