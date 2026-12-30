import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { measure } from '../scripts/accuracy.ts';
import { groupFiles, parseJsonc } from '../src/config.ts';
import { createCompiler6 } from '../src/compiler6.ts';
import { createCompiler7, Engine, isSecret, isShown, listFiles, Store } from '../src/index.ts';

const fixtures = path.resolve(import.meta.dirname, '../../../fixtures');
const dirs: string[] = [];
const open: Engine[] = [];
afterAll(() => {
  open.forEach((e) => e.close());
  dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
});
function repo(files: Record<string, string> | string): string {
  const d = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-test-'));
  dirs.push(d);
  if (typeof files === 'string') cpSync(path.join(fixtures, files), d, { recursive: true });
  else for (const [f, t] of Object.entries(files)) write(d, f, t);
  return d;
}
function write(d: string, f: string, t: string): void {
  mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
  writeFileSync(path.join(d, f), t);
}
async function engine(d: string, store?: Store): Promise<Engine> {
  const e = await Engine.open(d, { createCompiler: createCompiler7, ...(store ? { store } : {}) });
  open.push(e);
  return e;
}
const edges = (e: Engine): string[] => e.graph.allEdges().map((x) => `${x.from} ${x.certain ? '->' : '~>'} ${x.to} ${x.kind} ${x.line} ${x.count}`).sort();

describe('doğruluk', () => {
  for (const [name, create] of [['7.1', createCompiler7], ['6.0', createCompiler6]] as const)
    test(`TypeScript ${name}: test setindeki bağlantılar`, async () => {
      const s = await measure(create);
      const sum = (f: (x: (typeof s)[number]) => number): number => s.reduce((n, x) => n + f(x), 0);
      expect(s.flatMap((x) => x.wrong)).toEqual([]);
      expect(sum((x) => x.found) / sum((x) => x.expected)).toBeGreaterThan(0.95);
      // eval ile çağrı bulunamaz; bilinen sınır.
      expect(s.flatMap((x) => x.missed)).toEqual(['olası run.js#viaEval > run.js#direct']);
    }, 60_000);
});

describe('dosyalar', () => {
  test('gizli dosyalar git’e eklenmiş olsa bile atlanır', () => {
    for (const f of ['.env', 'a/.env.local', 'server.pem', 'x/id_rsa', 'prod.env', '.npmrc', 'credentials.json', 'service-account-x.json', 'k.pfx']) expect(isSecret(f), f).toBe(true);
    for (const f of ['.env.example', 'src/env.ts', 'secrets.ts', 'key.js']) expect(isSecret(f), f).toBe(false);
    expect(isShown('config/secrets.json')).toBe(false);
  });
  test('git yokken .gitignore ve ek kalıplar uygulanır', async () => {
    const d = repo({ 'a.js': '', '.gitignore': 'build/\n*.gen.js\n', 'build/x.js': '', 'b.gen.js': '', '.env': 'X=1', 'alt/.gitignore': '/yok.js', 'alt/yok.js': '', 'alt/var.js': '', 'node_modules/p/i.js': '', 'eski/z.js': '' });
    expect(await listFiles(d, { exclude: ['eski/'] })).toEqual(['a.js', 'alt/var.js']);
  });
  test('yorumlu JSON okunur', () => {
    expect(parseJsonc('{ // x\n "a": "http://b,}", /* y */ "c": [1, 2,], }')).toEqual({ a: 'http://b,}', c: [1, 2] });
  });
  test('tsconfig’den çalıştırılabilir ayar alınmaz', () => {
    const d = repo({ 'tsconfig.json': JSON.stringify({ compilerOptions: { plugins: [{ name: './kotu.js' }], contentMappers: ['./kotu.js'], outDir: 'x', paths: { '@/*': ['./src/*'] } } }), 'src/a.ts': '' });
    const o = groupFiles(d, ['src/a.ts', 'tsconfig.json'])[0]!.options;
    expect(Object.keys(o).sort()).toEqual(['allowImportingTsExtensions', 'allowJs', 'checkJs', 'jsx', 'module', 'moduleResolution', 'noEmit', 'paths', 'skipLibCheck', 'strict', 'target', 'types']);
  });
});

describe('canlı güncelleme', () => {
  const base = {
    'a.js': "import { b } from './b.js';\nexport function a() { return b(); }\n",
    'b.js': "import { c } from './c.js';\nexport function b() { return c() + 1; }\nexport function yan() { return 0; }\n",
    'c.js': 'export function c() { return 1; }\n',
  };
  test('gövde değişikliği kullananlara derece derece yayılır', async () => {
    const d = repo(base), e = await engine(d);
    write(d, 'c.js', 'export function c() { return 22; }\n');
    const { impact } = await e.apply(['c.js']);
    expect(impact!.changed).toEqual([{ id: 'c.js#c', change: 'changed' }]);
    expect(impact!.items.map((i) => [i.id, i.depth, i.certain])).toEqual([['c.js#c', 0, true], ['b.js#b', 1, true], ['a.js#a', 2, true]]);
  });
  test('yorum ve boşluk değişikliği etki sayılmaz', async () => {
    const d = repo(base), e = await engine(d);
    write(d, 'c.js', '// not\nexport function c() {\n  /* x */ return 1;\n}\n');
    expect((await e.apply(['c.js'])).impact).toBeNull();
    expect(e.graph.symbols.get('c.js#c')!.line).toBe(2);
  });
  test('eksik fonksiyon eklenince onu bekleyen çağrı hemen bağlanır', async () => {
    const d = repo({ 'a.js': "import { yeni } from './b.js';\nexport function a() { return yeni(); }\n", 'b.js': 'export const x = 1;\n' }), e = await engine(d);
    write(d, 'b.js', 'export const x = 1;\nexport function yeni() { return 2; }\n');
    expect((await e.apply(['b.js'])).impact!.items.map((i) => [i.id, i.depth])).toEqual([['b.js#yeni', 0], ['a.js#a', 1]]);
  });
  test('dosyaya yeni kod eklemek, onu içe aktaran herkesi yakmaz', async () => {
    const d = repo(base), e = await engine(d);
    const c = readFileSync(path.join(d, 'c.js'), 'utf8');
    write(d, 'c.js', c + 'export function ek() {}\nexport const SABIT = 5;\nexport const ok = () => 1\n');
    expect((await e.apply(['c.js'])).impact!.items.map((i) => i.id).sort()).toEqual(['c.js#SABIT', 'c.js#ek', 'c.js#ok']);
    write(d, 'c.js', readFileSync(path.join(d, 'c.js'), 'utf8') + "console.log('açılış');\n");
    const items = (await e.apply(['c.js'])).impact!.items;
    expect(items.map((i) => [i.id, i.certain])).toEqual([['c.js', true], ['b.js', false]]);
  });
  test('klasör taşınınca diskle fark bulunur', async () => {
    const d = repo(base), e = await engine(d);
    renameSync(path.join(d, 'c.js'), path.join(d, 'c2.js'));
    write(d, 'alt/yeni.js', 'export const x = 1;\n');
    expect((await e.changedOnDisk()).sort()).toEqual(['alt/yeni.js', 'c.js', 'c2.js']);
  });
  test('silinen fonksiyonun kullananları gösterilir', async () => {
    const d = repo(base), e = await engine(d);
    write(d, 'c.js', 'export const x = 1;\n');
    const ids = (await e.apply(['c.js'])).impact!.items.map((i) => i.id);
    expect(ids).toContain('b.js#b');
    expect(ids).toContain('a.js#a');
  });
  test('dosya ekleme, silme ve gizli dosyayı görmezden gelme', async () => {
    const d = repo(base), e = await engine(d);
    write(d, 'd.js', "import { a } from './a.js';\nexport const d = () => a();\n");
    write(d, '.env', 'GIZLI=1');
    const r = await e.apply(['d.js', '.env']);
    expect(r.files).toEqual(['d.js']);
    expect(e.graph.usedBy('a.js#a').map((x) => x.from)).toEqual(['d.js#d']);
    unlinkSync(path.join(d, 'd.js'));
    await e.apply(['d.js']);
    expect(e.graph.results.has('d.js')).toBe(false);
    expect(e.graph.usedBy('a.js#a')).toEqual([]);
  });
  test('olası bağlantıdan geçen etki kesin sayılmaz', async () => {
    const d = repo({ 'x.js': "const h = { bir() { return 1; }, iki() { return 2; } };\nexport function sec(ad) { return h[ad](); }\nexport function dis() { return sec('bir'); }\n" });
    const e = await engine(d);
    write(d, 'x.js', readFileSync(path.join(d, 'x.js'), 'utf8').replace('return 1', 'return 9'));
    const items = (await e.apply(['x.js'])).impact!.items;
    expect(items.map((i) => [i.id, i.certain])).toEqual([['x.js#h.bir', true], ['x.js#sec', false], ['x.js#dis', false]]);
  });
  test('iki yer arasındaki yol', async () => {
    const e = await engine(repo(base));
    expect(e.graph.path('a.js#a', 'c.js#c')!.map((s) => s.id)).toEqual(['a.js#a', 'b.js#b', 'c.js#c']);
    expect(e.graph.path('a.js', 'c.js')!.length).toBe(3);
    expect(e.graph.path('c.js#c', 'a.js#a')).toBeNull();
  });

  // Asıl güvence: rastgele değişikliklerden sonra artımlı sonuç, baştan taramayla aynı olmalı.
  for (const name of ['esm-temel', 'commonjs', 'siniflar', 'ts-yollar', 'nesneler', 'express', 'jsx', 'monorepo'])
    test(`artımlı sonuç = baştan tarama (${name})`, async () => {
      const d = repo(name), e = await engine(d);
      let seed = 7;
      const rnd = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
      for (let i = 0; i < 8; i++) {
        const files = (await listFiles(d)).filter((f) => /\.[cm]?[jt]sx?$/.test(f));
        const f = files[rnd(files.length)]!, p = path.join(d, f), text = readFileSync(p, 'utf8');
        const lines = text.split('\n');
        const op = rnd(5);
        if (op === 0 && files.length > 3) unlinkSync(p);
        else if (op === 1) writeFileSync(p, lines.filter((_, k) => k !== rnd(lines.length)).join('\n'));
        else if (op === 2) writeFileSync(p, text + `\nfunction ek${i}() { return ${i}; }\nek${i}();\n`);
        else if (op === 3) write(d, `yeni${i}.js`, `export function yeni${i}() { return ${i}; }\nyeni${i}();\n`);
        else writeFileSync(p, text.replace(/function (\w+)/, 'function $1Yeni'));
        await e.apply([f, `yeni${i}.js`]);
        while (e.settle().left);
        const full = await engine(d);
        expect(edges(e), `adım ${i}, işlem ${op}, ${f}`).toEqual(edges(full));
        full.close();
      }
    }, 60_000);
});

describe('kayıt', () => {
  test('yeniden açılışta aynı grafik ve etki geçmişi', async () => {
    const d = repo('siniflar'), db = path.join(repo({}), 'x.db');
    const e1 = await Engine.open(d, { createCompiler: createCompiler7, store: new Store(db) });
    const before = edges(e1);
    const f = e1.graph.symbols.values().next().value!.file;
    write(d, f, readFileSync(path.join(d, f), 'utf8') + '\nexport function sonradan() {}\n');
    await e1.apply([f]);
    e1.close();
    const s = new Store(db);
    const e2 = await Engine.open(d, { createCompiler: () => { throw new Error('derleyici gerekmemeli'); }, store: s });
    expect(edges(e2)).toEqual(before);
    expect(e2.graph.symbols.has(`${f}#sonradan`)).toBe(true);
    expect(s.impacts()).toHaveLength(1);
    e2.close();
  });
  test('kapalıyken değişen dosya açılışta yenilenir', async () => {
    const d = repo({ 'a.js': 'export function a() {}\n' }), db = path.join(repo({}), 'x.db');
    (await Engine.open(d, { createCompiler: createCompiler7, store: new Store(db) })).close();
    write(d, 'a.js', 'export function a() {}\nexport function b() { a(); }\n');
    const e = await Engine.open(d, { createCompiler: createCompiler7, store: new Store(db) });
    expect(edges(e)).toEqual(['a.js#b -> a.js#a call 2 1']);
    e.close();
  });
});
