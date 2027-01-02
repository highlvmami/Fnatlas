import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createCompiler7 } from '../src/compiler7.ts';
import { Engine } from '../src/engine.ts';
import { shared } from '../src/files.ts';
import { dirty } from '../src/health.ts';
import { risk } from '../src/risk.ts';

let dir = '', engine: Engine;
const write = (f: string, t: string): void => {
  mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
  writeFileSync(path.join(dir, f), t);
};
beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-çok-'));
  write('ortak/package.json', '{"name":"@biz/ortak","main":"src/index.ts"}');
  write('ortak/src/index.ts', 'export function bicim(x: number) { return String(x); }\n');
  write('is/sunucu/package.json', '{"name":"sunucu","dependencies":{"express":"*","@biz/ortak":"*"}}');
  write('is/sunucu/app.js', "import express from 'express';\nimport { bicim } from '@biz/ortak';\nconst app = express();\nfunction listele(req, res) { res.json(bicim(1)); }\napp.get('/api/urunler', listele);\napp.listen(3000);\n");
  write('is/sunucu/gizli.js', 'export const gizli = 1;\n');
  write('is/sunucu/.gitignore', 'gizli.js\n');
  write('is/arayuz/main.js', "export async function yukle() { return fetch('http://localhost:3000/api/urunler'); }\n");
  write('is/baska/x.js', 'export const x = 1;\n');
  for (const r of ['ortak', 'is/sunucu', 'is/arayuz']) for (const a of [['init', '-q'], ['add', '-A'], ['commit', '-qm', 'x']]) execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: path.join(dir, r), stdio: 'pipe' });
  const s = shared(['ortak', 'is/sunucu', 'is/arayuz'].map((r) => path.join(dir, r)))!;
  expect(s).toEqual({ root: dir, repos: ['is/arayuz', 'is/sunucu', 'ortak'] });
  engine = await Engine.open(s.root, { createCompiler: createCompiler7, repos: s.repos });
}, 60_000);
afterAll(() => {
  engine.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('repolar paket adı ve API adresiyle bağlanır, seçilmeyen ve yok sayılan dosya girmez', () => {
  const files = [...engine.graph.results.keys()];
  expect(files).toContain('is/sunucu/app.js');
  expect(files.filter((f) => f.startsWith('is/baska') || f.endsWith('gizli.js'))).toEqual([]);
  const link = (a: string, b: string): { kind: string } | undefined => engine.graph.allEdges().find((e) => e.from === a && e.to === b);
  expect(link('is/sunucu/app.js#listele', 'ortak/src/index.ts#bicim')).toMatchObject({ kind: 'call' });
  expect(link('is/arayuz/main.js#yukle', 'is/sunucu/app.js#listele')).toMatchObject({ kind: 'http' });
});
test('bir repodaki değişikliğin öbür repolardaki etkisi görünür', async () => {
  write('ortak/src/index.ts', 'export function bicim(x: number, y: number) { return String(x + y); }\n');
  write('is/sunucu/yeni.js', 'export const yeni = () => 1;\n');
  write('is/sunucu/gizli.js', 'export const gizli = 2;\n');
  const { impact } = await engine.apply(['ortak/src/index.ts', 'is/sunucu/yeni.js', 'is/sunucu/gizli.js', 'is/baska/x.js']);
  expect(impact!.items.map((i) => i.id)).toEqual(expect.arrayContaining(['ortak/src/index.ts#bicim', 'is/sunucu/app.js#listele', 'is/arayuz/main.js#yukle']));
  expect(engine.graph.results.has('is/sunucu/gizli.js')).toBe(false);
  expect(await dirty(engine.root, engine.repos)).toEqual(['is/sunucu/yeni.js', 'ortak/src/index.ts']);
  const r = await risk(engine);
  expect(r.files).toEqual([{ path: 'is/sunucu/yeni.js', status: 'added' }, { path: 'ortak/src/index.ts', status: 'changed' }]);
  expect(r.broken.map((b) => b.id)).toEqual(['is/sunucu/app.js#listele']);
});
test('iç içe ya da aynı klasörler reddedilir', () => {
  expect(shared([dir, path.join(dir, 'ortak')])).toBeNull();
  expect(shared([dir, dir.toUpperCase()])).toBeNull();
  expect(shared(['C:\\a', 'D:\\b'])).toBeNull();
});
