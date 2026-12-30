import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { run } from '../src/cli.ts';

let dir = '';
const write = (f: string, t: string): void => {
  mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
  writeFileSync(path.join(dir, f), t);
};
const cli = async (...a: string[]): Promise<{ code: number; out: string; err: string }> => {
  let out = '', err = '';
  const code = await run(a, { version: '9.9.9', cwd: dir, lang: 'tr', color: false, out: (s) => (out += s + '\n'), err: (s) => (err += s + '\n') });
  return { code, out, err };
};
beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-test-'));
  write('package.json', '{"type":"module","scripts":{"start":"node a.js","test":"node --test"}}');
  write('a.js', "import { b } from './b.js';\nexport function a() { return b(1); }\na();\n");
  write('b.js', 'export function b(x) { return x; }\nfunction bos() {}\n');
  write('b.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\nimport { b } from './b.js';\ntest('b', () => assert.equal(b(1), 1));\n");
  const git = (...x: string[]): unknown => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...x], { cwd: dir, stdio: 'pipe' });
  git('init', '-q'), git('add', '-A'), git('commit', '-qm', 'x');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('değişiklik yokken', async () => {
  expect(await cli('risk')).toMatchObject({ code: 0, out: 'Değişiklik yok.\n' });
});
test('risk, eşik, JSON ve testleri çalıştırma', async () => {
  write('b.js', 'export function b(x) { return x + 1; }\nfunction bos() {}\n');
  const r = await cli('risk');
  expect(r.out).toContain('Risk: DÜŞÜK');
  expect(r.out).toContain('~ b  b.js:1');
  expect(JSON.parse((await cli('risk', '--json')).out)).toMatchObject({ level: 'low', tests: [{ file: 'b.test.js', certain: true }] });
  const t = await cli('tests', '--run');
  expect(t.code).toBe(1); // b(1) artık 2 döndürüyor
  expect(t.out).toContain('b.test.js');
  write('b.js', 'export function b(x, y) { return x; }\nfunction bos() {}\nexport function c() {}\n');
  expect((await cli('risk', '--fail-on', 'medium')).code).toBe(1);
  expect((await cli('risk', '--lang=en')).out).toContain('passes 1, needs 2  (possible)');
  expect((await cli('tests', '--run')).code).toBe(0);
});
test('etki, yol, kullanılmayan', async () => {
  expect((await cli('impact', 'b')).out).toContain('a  a.js:2');
  expect((await cli('impact', 'b.js:1', '--json')).out).toContain('"id": "b.js#b"');
  expect((await cli('path', 'a', 'b')).out).toBe('a  a.js:2\n  → b  b.js:1\n');
  expect((await cli('unused')).out).toContain('bos  b.js:2  hiç kullanılmıyor');
  expect((await cli('cycles')).out).toBe('Bulunamadı.\n');
});
test('hatalar', async () => {
  expect(await cli('yok')).toMatchObject({ code: 2 });
  expect((await cli('impact', 'olmayan')).err).toContain('Haritada bulunamadı: olmayan');
  expect((await cli('risk', '--kotu')).code).toBe(2);
  expect((await cli('risk', '--base', 'olmayan')).err).toContain('olmayan bulunamadı');
  expect((await cli('--version')).out).toBe('9.9.9\n');
});
