import { mkdtempSync, realpathSync, rmSync, writeFileSync, readFileSync, cpSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { measureFlow } from '../scripts/flow-accuracy.ts';
import { createCompiler7, Engine, matchPath, Store } from '../src/index.ts';

const dirs: string[] = [];
const copy = (): string => { const d = mkdtempSync(path.join(realpathSync(os.tmpdir()), 'fnatlas-yol-')); dirs.push(d); cpSync(path.resolve(import.meta.dirname, '../../../fixtures/yol'), d, { recursive: true }); return d; };
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true, maxRetries: 5 })));

test('elle doğrulanmış yolların hepsi bulunur, fazlası yoktur', async () => {
  const s = await measureFlow();
  expect(s.missed).toEqual([]);
  expect(s.wrong).toEqual([]);
}, 30000);

test('adres kalıpları', () => {
  expect(matchPath('/a/:id', '/a/…')).toBe(2);
  expect(matchPath('/a/:id', '/a/5')).toBe(2);
  expect(matchPath('/a/ben', '/a/…')).toBe(1);
  expect(matchPath('/a/:id', '/a')).toBe(0);
  expect(matchPath('/a/:id/b', '/a/…/c')).toBe(0);
  expect(matchPath('/a/*', '/a/b/c')).toBe(2);
  expect(matchPath('/a/v-:id', '/a/…')).toBe(1);
});

test('düğmeden tabloya adımlar sırayla çıkar ve önbellekten aynı gelir', async () => {
  const d = copy(), db = path.join(d, '..', path.basename(d) + '.db');
  dirs.push(db, db + '-wal', db + '-shm');
  const open = (): Promise<Engine> => Engine.open(d, { createCompiler: createCompiler7, store: new Store(db) });
  let e = await open();
  const steps = (): string[] => e.graph.flow().path('DELETE /api/posts/:id').map((s) => `${s.kind} ${s.text}`);
  const want = ['button Sil', 'request DELETE /api/posts/…', 'route DELETE /api/posts/:id', 'guard express.json()', 'guard sayac', 'guard girisGerekli', 'code deletePost', 'table posts'].filter((x) => !x.includes('express.json'));
  expect(steps()).toEqual(want);
  e.close();
  e = await open();
  expect(steps()).toEqual(want);
  // Sunucudaki değişikliğin arayüzdeki etkisi de görünür.
  const f = path.join(d, 'models/posts.js');
  writeFileSync(f, readFileSync(f, 'utf8').replace("prepare('DELETE FROM posts", "prepare('/* */DELETE FROM posts"));
  const { impact } = await e.apply(['models/posts.js']);
  expect(impact?.items.map((i) => i.id)).toContain('public/app.js#satir');
  e.close();
}, 30000);

test('adresi değişen rotanın eski istekleri uyarılır', async () => {
  const d = copy(), e = await Engine.open(d, { createCompiler: createCompiler7 });
  const f = path.join(d, 'routes/admin.js'), old = readFileSync(f, 'utf8');
  writeFileSync(f, old.replace("'/users/:id/role'", "'/users/:id/rol'"));
  const { impact } = await e.apply(['routes/admin.js']);
  expect(impact?.broken?.filter((b) => b.reason === 'route')).toMatchObject([{ what: 'PATCH /api/admin/users/…/role', certain: true }]);
  // Geri alınınca uyarı çıkmaz; yalnızca gövdenin değişmesi de adresi bozmaz.
  writeFileSync(f, old + '\nexport const ek = 1;\n');
  expect((await e.apply(['routes/admin.js'])).impact?.broken?.filter((b) => b.reason === 'route') ?? []).toEqual([]);
  e.close();
}, 30000);
