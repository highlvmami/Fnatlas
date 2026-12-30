import { expect, test } from 'vitest';
import { HOLE, looksSql, parseSql } from '../src/sql.ts';

const t = (sql: string): string => parseSql(sql).tables.map((x) => `${x.mode[0]}:${x.name}`).join(' ');
const c = (sql: string): string => parseSql(sql).columns.map((x) => `${x.mode[0]}:${x.table ?? x.among!.join('|')}.${x.name}`).join(' ');

test('okuma, yazma ve tanımlama ayrılır', () => {
  expect(t('SELECT * FROM posts')).toBe('r:posts');
  expect(t('INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (?, ?)')).toBe('w:post_tags');
  expect(t('DELETE FROM a WHERE id IN (SELECT id FROM b)')).toBe('w:a r:b');
  expect(t('UPDATE users SET name = ? WHERE id = ?')).toBe('w:users');
  expect(t('INSERT INTO s (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')).toBe('w:s');
  expect(t('CREATE TABLE IF NOT EXISTS x (id INTEGER PRIMARY KEY, ad TEXT, UNIQUE (ad)); CREATE INDEX i ON x(ad)')).toBe('d:x');
  expect(t('SELECT 1 FROM a, b LEFT JOIN "C" ON a.x = c.x')).toBe('r:a r:b r:c');
  expect(t('INSERT INTO a SELECT * FROM b')).toBe('w:a r:b');
});
test('geçici sorgu adı ve alt sorgu tablo sayılmaz', () => {
  expect(t('WITH son AS (SELECT id FROM posts) SELECT * FROM son JOIN users u ON u.id = son.id')).toBe('r:posts r:users');
  expect(t('SELECT x.n FROM (SELECT COUNT(*) AS n FROM posts) x')).toBe('r:posts');
});
test('sütunlar takma ad üzerinden tablosuna bağlanır', () => {
  expect(c('SELECT p.id, u.name FROM posts p JOIN users u ON u.id = p.user_id')).toBe('r:posts.id r:users.name r:users.id r:posts.user_id');
  expect(c('SELECT id, COUNT(*) AS n FROM posts ORDER BY n')).toBe('r:posts.id');
  expect(c('UPDATE posts SET text = ?, n = n + 1 WHERE id = ?')).toBe('w:posts.text w:posts.n r:posts.n r:posts.id');
  expect(c('INSERT INTO posts (user, text) VALUES (?, ?)')).toBe('w:posts.user w:posts.text');
  expect(c('SELECT name FROM a JOIN b ON a.id = b.id')).toBe('r:a|b.name r:a.id r:b.id');
  expect(c('SELECT * FROM posts')).toBe('r:posts.*');
  expect(c('CREATE TABLE x (id INTEGER, ad TEXT DEFAULT (lower(1)), UNIQUE (ad))')).toBe('d:x.id d:x.ad');
  expect(c('ALTER TABLE x ADD COLUMN yeni TEXT')).toBe('d:x.yeni');
});
test('çalışırken belli olan bölüm açık kalır', () => {
  expect(parseSql(`SELECT id FROM ${HOLE} WHERE a = 1`)).toMatchObject({ tables: [], open: true });
  expect(t(`SELECT id FROM stories WHERE ${HOLE} AND x IS NOT NULL`)).toBe('r:stories');
});
test('düğme yazısı SQL sanılmaz', () => {
  expect(looksSql('Delete from list', false)).toBe(false);
  expect(looksSql('Select a file from the list', false)).toBe(false);
  expect(looksSql('Update', true)).toBe(false);
  expect(looksSql('select id from posts', true)).toBe(true);
  expect(looksSql('\n SELECT id FROM posts', false)).toBe(true);
  expect(looksSql(' NOT IN (SELECT blocked_id FROM blocks WHERE a = ?)', false)).toBe(true);
});
