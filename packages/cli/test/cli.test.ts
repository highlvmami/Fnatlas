import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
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
test('silinse ne olur, branch karşılaştırma', async () => {
  expect((await cli('without', 'b')).out).toContain('a.js:2  a → b');
  expect((await cli('without', 'bos')).out).toContain('Bunu kullanan başka yer bulunmadı');
  const same = await cli('compare', 'HEAD');
  expect(same).toMatchObject({ code: 0 });
  expect(same.out).toContain('Çakışan yer bulunmadı.');
  expect((await cli('compare')).code).toBe(2);
  expect((await cli('compare', 'olmayan')).err).toContain('olmayan bulunamadı');
});
test('README şeması', async () => {
  expect((await cli('diagram')).out).toMatch(/^flowchart TD\n/);
  expect((await cli('diagram', '--svg', '--lang=en')).out).toMatch(/^<svg [\s\S]*2 files[\s\S]*<\/svg>\n$/);
});
test('hatalar', async () => {
  expect(await cli('yok')).toMatchObject({ code: 2 });
  expect((await cli('impact', 'olmayan')).err).toContain('Haritada bulunamadı: olmayan');
  expect((await cli('risk', '--kotu')).code).toBe(2);
  expect((await cli('risk', '--base', 'olmayan')).err).toContain('olmayan bulunamadı');
  expect((await cli('--version')).out).toBe('9.9.9\n');
});

test('eklentinin kanalı: etki sayısı ve kaydetme', async () => {
  const pipe = `\\\\.\\pipe\\fnatlas-test-${process.pid}`, got: Record<string, unknown>[] = [];
  let socket!: net.Socket;
  const server = net.createServer((s) => {
    socket = s;
    s.on('data', (d) => got.push(...String(d).trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>)));
  }).listen(pipe);
  const end = cli('serve', pipe);
  const ask = async (m: Record<string, unknown>): Promise<unknown> => {
    socket.write(JSON.stringify(m) + '\n');
    return (await vi.waitUntil(() => got.find((x) => x.id === m.id), 5000))!.ok;
  };
  await vi.waitUntil(() => got.some((x) => x.ready), 10000);
  expect(await ask({ id: 1, method: 'lens', file: 'b.js' })).toContainEqual(expect.objectContaining({ id: 'b.js#b', line: 1, possible: 0 }));
  write('d.js', "import { b } from './b.js';\nexport const d = () => b(1, 2);\n");
  expect(await ask({ id: 2, method: 'saved', files: ['d.js'] })).toEqual({ changed: true });
  expect(await ask({ id: 3, method: 'impact', symbol: 'b.js#b' })).toContainEqual({ id: 'd.js#d', file: 'd.js', line: 2, depth: 1, certain: true });
  socket.destroy();
  server.close();
  expect((await end).code).toBe(0);
});

test('api, table, alerts ve silinen adres', async () => {
  const web = path.join(dir, 'yol'), at = (...a: string[]) => cli(...a, '-C', web);
  cpSync(path.resolve(import.meta.dirname, '../../../fixtures/yol'), web, { recursive: true });
  const git = (...x: string[]): unknown => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...x], { cwd: web, stdio: 'pipe' });
  git('init', '-q'), git('add', '-A'), git('commit', '-qm', 'x');
  const one = await at('api', 'DELETE', '/api/posts/:id');
  expect(one.out.split('\n')[0]).toContain('Düğme: Sil');
  expect(one.out).toContain('Tablo: posts');
  expect((await at('api')).out).toContain('API adresleri');
  expect((await at('table', 'posts.text')).out).toMatch(/Yazanlar[^]*createPost/);
  expect((await at('table', 'yok')).code).toBe(2);
  expect((await at('alerts')).out).toMatch(/Korumasız görünen adresler[^]*Sunucuda karşılığı olmayan/);
  const f = path.join(web, 'routes/admin.js');
  writeFileSync(f, readFileSync(f, 'utf8').replace("'/users/:id/role'", "'/users/:id/rol'"));
  expect((await at('risk')).out).toContain('PATCH /api/admin/users/…/role isteğinin sunucuda karşılığı kalmadı  (olası)');
}, 30000);
test('PR özeti: tek yorum yazılır ve sonra güncellenir, adlar biçimi bozamaz', async () => {
  const git = (...x: string[]): unknown => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...x], { cwd: dir, stdio: 'pipe' });
  git('add', '-A'), git('commit', '-qm', 'önce', '--allow-empty');
  const at = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  write('sil.js', 'export function sil(a) { return a; }\n'), write('kullan.js', "import { sil } from './sil.js';\nexport const kullan = () => sil(1);\n");
  git('add', '-A'), git('commit', '-qm', 'taban');
  write('sil.js', "export function sil(a, b) { return a + b; }\nexport class X { '`@biri` <img src=x>'() { return 1; } }\n");
  git('add', '-A'), git('commit', '-qm', 'pr');
  const p = await cli('pr');
  expect(p.code).toBe(0);
  expect(p.out).toMatch(/^<!-- fnatlas-pr -->\n## Bu PR neye dokunuyor/);
  expect(p.out).toContain('`kullan` `kullan.js:2`');
  expect(p.out).not.toContain('<img');
  expect(p.out).not.toMatch(/`@biri`/);
  expect((await cli('pr', '--fail-on', 'medium', '--lang', 'en')).code).toBe(1);

  const seen: { method: string; url: string; auth: string | undefined; body: string }[] = [], comments: { id: number; user: { type: string }; body: string }[] = [{ id: 1, user: { type: 'User' }, body: '<!-- fnatlas-pr --> taklit' }];
  let refuse = false;
  const server = http.createServer((q, s) => {
    let body = '';
    q.on('data', (d) => (body += d)).on('end', () => {
      seen.push({ method: q.method!, url: q.url!, auth: q.headers.authorization, body });
      if (refuse && q.method !== 'GET') return void s.writeHead(403).end('{}');
      if (q.method === 'POST') comments.push({ id: 2, user: { type: 'Bot' }, body: JSON.parse(body).body });
      s.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(q.method === 'GET' ? comments : {}));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const event = path.join(dir, '.git', 'olay.json'), sum = path.join(dir, '.git', 'ozet.md');
  writeFileSync(event, '{"pull_request":{"number":7}}');
  const action = (fail = ''): Promise<{ code: number | null; out: string }> => new Promise((ok) => {
    const c = spawn(process.execPath, [path.resolve(import.meta.dirname, '../../../action/run.mjs')], { cwd: dir, env: { ...process.env, GITHUB_WORKSPACE: dir, GITHUB_REPOSITORY: 'a/b', GITHUB_EVENT_PATH: event, GITHUB_STEP_SUMMARY: sum, GITHUB_API_URL: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`, FNATLAS_TOKEN: 'deneme', FNATLAS_LANG: 'tr', FNATLAS_FAIL_ON: fail } });
    let out = '';
    c.stdout.on('data', (d) => (out += d)), c.stderr.on('data', (d) => (out += d));
    c.on('close', (code) => ok({ code, out }));
  });
  try {
    expect(await action()).toMatchObject({ code: 0 });
    expect(await action('medium')).toMatchObject({ code: 1 });
    expect(seen.filter((x) => x.method !== 'GET').map((x) => `${x.method} ${x.url}`)).toEqual(['POST /repos/a/b/issues/7/comments', 'PATCH /repos/a/b/issues/comments/2']);
    expect(seen.every((x) => x.auth === 'Bearer deneme')).toBe(true);
    refuse = true;
    const r = await action();
    expect(r.code).toBe(0);
    expect(r.out).toContain('::warning::');
    expect(readFileSync(sum, 'utf8')).toContain('Bu PR neye dokunuyor');
  } finally {
    server.close();
    git('reset', '-q', '--hard', at);
  }
}, 60_000);
