import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { createCompiler7, Engine, risk, testedBy, unused, type Impact } from '../src/index.ts';

const dirs: string[] = [], open: Engine[] = [];
afterAll(() => {
  open.forEach((e) => e.close());
  dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
});
const write = (d: string, f: string, t: string): void => {
  mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
  writeFileSync(path.join(d, f), t);
};
const start = async (files: Record<string, string>): Promise<{ d: string; e: Engine }> => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-dil-'));
  dirs.push(d);
  for (const [f, t] of Object.entries(files)) write(d, f, t);
  const e = await Engine.open(d, { createCompiler: createCompiler7 });
  open.push(e);
  return { d, e };
};
const save = async ({ d, e }: { d: string; e: Engine }, f: string, t: string): Promise<Impact> => {
  write(d, f, t);
  return (await e.apply([f])).impact!;
};
const lit = (i: Impact): string[] => i.items.filter((x) => x.depth > 0).map((x) => `${x.id}${x.certain ? '' : ' ?'}`).sort();
const broke = (i: Impact): string[] => (i.broken ?? []).map((b) => `${b.id}:${b.line} ${b.reason}${b.certain ? '' : ' ?'}`).sort();
const links = (e: Engine, f: string): string[] => e.graph.results.get(f)!.edges.filter((x) => x.kind !== 'import').map((x) => `${x.from} ${x.to}`).sort();
const idle = ({ d, e }: { d: string; e: Engine }): string[] => unused(d, e.graph, (f) => e.source(f)).map((u) => `${u.id} ${u.why}`).sort();

const py = {
  'app/__init__.py': '',
  'app/kayit.py': 'def kaydet(ad, yas=0):\n    return bicim(ad)\n\n\ndef bicim(ad):\n    return ad.strip()\n\n\ndef bosta():\n    return 1\n',
  'ana.py': 'from app.kayit import kaydet\n\n\ndef calis():\n    """kaydet() burada yalnızca yazı"""\n    return kaydet("a", 2)\n\n\nif __name__ == "__main__":\n    calis()\n',
  'tests/test_kayit.py': 'from app import kayit\n\n\ndef test_bicim():\n    assert kayit.bicim(" a ") == "a"\n',
};
test('Python: kaydetme etkisi, bozulan çağrı ve silinen ad', async () => {
  const r = await start(py);
  let i = await save(r, 'app/kayit.py', py['app/kayit.py'].replace('.strip()', '.strip().lower()'));
  expect(lit(i)).toEqual(['ana.py', 'ana.py#calis', 'app/kayit.py#kaydet', 'tests/test_kayit.py#test_bicim']);
  i = await save(r, 'app/kayit.py', py['app/kayit.py'].replace('ad, yas=0', 'ad'));
  expect(broke(i)).toEqual(['ana.py#calis:6 many']);
  i = await save(r, 'app/kayit.py', py['app/kayit.py'].replace('def kaydet', 'def sakla'));
  expect(broke(i)).toEqual(['ana.py#calis:6 removed']);
  i = await save(r, 'app/kayit.py', py['app/kayit.py']);
  expect(lit(i)).toContain('ana.py#calis');
});
test('Python: kullanılmayan kod ve testten geçen yol', async () => {
  const r = await start(py);
  expect(idle(r)).toEqual(['app/kayit.py#bosta never']);
  expect([...testedBy(r.e.graph).keys()].filter((x) => x.startsWith('app/kayit.py#'))).toEqual(['app/kayit.py#bicim']);
});

const go = {
  'go.mod': 'module ornek.com/a\n\ngo 1.24\n',
  'main.go': 'package main\n\nimport "ornek.com/a/depo"\n\nfunc main() {\n\td := depo.Yeni()\n\td.Ekle("a")\n\t_ = depo.Say(d)\n}\n',
  'depo/depo.go': 'package depo\n\ntype Depo struct{ l []string }\n\nfunc Yeni() *Depo { return &Depo{} }\n\nfunc (d *Depo) Ekle(s string) { d.l = append(d.l, temiz(s)) }\n\nfunc Say(d *Depo) int { return len(d.l) }\n',
  'depo/temiz.go': 'package depo\n\nfunc temiz(s string) string { return s }\n\nfunc bosta() {}\n',
};
test('Go: aynı paketteki dosyalar, bozulan çağrı ve silinen ad', async () => {
  const r = await start(go);
  let i = await save(r, 'depo/temiz.go', go['depo/temiz.go'].replace('return s }', 'return s + "" }'));
  expect(lit(i)).toEqual(['depo/depo.go#Depo.Ekle', 'main.go#main']);
  i = await save(r, 'depo/temiz.go', go['depo/temiz.go'].replace('(s string)', '(s string, n int)'));
  expect(broke(i)).toEqual(['depo/depo.go#Depo.Ekle:7 few']);
  i = await save(r, 'depo/temiz.go', go['depo/temiz.go'].replace('func temiz', 'func arit'));
  expect(broke(i)).toEqual(['depo/depo.go#Depo.Ekle:7 removed']);
  await save(r, 'depo/temiz.go', go['depo/temiz.go']);
  i = await save(r, 'depo/depo.go', go['depo/depo.go'].replace('func Say', 'func Sayi'));
  expect(broke(i)).toEqual(['main.go#main:8 removed']);
});
test('Go: kullanılmayan kod ve yeni dosya', async () => {
  const r = await start(go);
  expect(idle(r)).toEqual(['depo/temiz.go#bosta never']);
  await save(r, 'depo/ek.go', 'package depo\n\nfunc Ek() { bosta() }\n');
  expect(links(r.e, 'depo/ek.go')).toEqual(['depo/ek.go#Ek depo/temiz.go#bosta']);
});

const cs = {
  'A.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType></PropertyGroup></Project>',
  'Program.cs': 'using A.Kayitlar;\n\nvar d = new Depo();\nd.Ekle("a");\nConsole.WriteLine(d.Say());\n',
  'Kayitlar/Depo.cs': 'namespace A.Kayitlar;\n\npublic class Depo\n{\n    private readonly List<string> _l = [];\n    public void Ekle(string s) => _l.Add(Temiz.Yap(s));\n    public int Say() => _l.Count;\n    public int Bosta() => 0;\n}\n',
  'Kayitlar/Temiz.cs': 'namespace A.Kayitlar;\n\ninternal static class Temiz\n{\n    public static string Yap(string s) => s.Trim();\n}\n',
};
test('C#: ad alanı üzerinden etki, bozulan çağrı ve silinen tür', async () => {
  const r = await start(cs);
  let i = await save(r, 'Kayitlar/Temiz.cs', cs['Kayitlar/Temiz.cs'].replace('s.Trim()', 's.Trim().ToLower()'));
  expect(lit(i)).toEqual(['Kayitlar/Depo.cs#Depo.Ekle', 'Program.cs']);
  i = await save(r, 'Kayitlar/Temiz.cs', cs['Kayitlar/Temiz.cs'].replace('(string s)', '(string s, bool k)'));
  expect(broke(i)).toEqual(['Kayitlar/Depo.cs#Depo.Ekle:6 few']);
  await save(r, 'Kayitlar/Temiz.cs', cs['Kayitlar/Temiz.cs']);
  i = await save(r, 'Kayitlar/Depo.cs', cs['Kayitlar/Depo.cs'].replace('class Depo', 'class Ambar'));
  expect(broke(i)).toEqual(['Program.cs:3 removed ?']);
});
test('C#: kullanılmayan yöntem önerilir, çerçevenin çağırdığı önerilmez', async () => {
  const r = await start({ ...cs, 'Kayitlar/Ozel.cs': 'namespace A.Kayitlar;\n\npublic class Ozel : Exception\n{\n    public override string ToString() => "x";\n}\n' });
  expect(idle(r)).toEqual(['Kayitlar/Depo.cs#Depo.Bosta never', 'Kayitlar/Ozel.cs file']);
});

test('commit riski yeni dillerde de değişen işlevi ve bozulan çağrıyı gösterir', async () => {
  const r = await start({ ...go, ...py });
  const git = (...a: string[]): void => void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: r.d, stdio: 'pipe' });
  git('init', '-q'), git('add', '-A'), git('commit', '-qm', 'x');
  await save(r, 'depo/temiz.go', go['depo/temiz.go'].replace('(s string)', '(s string, n int)'));
  await save(r, 'app/kayit.py', py['app/kayit.py'].replace('def kaydet', 'def sakla'));
  const x = await risk(r.e);
  expect(x.changed.map((c) => `${c.id} ${c.change}`).sort()).toEqual(['app/kayit.py#kaydet removed', 'app/kayit.py#sakla added', 'depo/temiz.go#temiz changed']);
  expect(x.broken.map((b) => `${b.id} ${b.reason}`).sort()).toEqual(['ana.py#calis removed', 'depo/depo.go#Depo.Ekle few']);
  expect(x.level).toBe('high');
});
