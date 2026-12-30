import Database from 'better-sqlite3';
export const db = new Database(process.env.DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, token TEXT);
  CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), text TEXT);
  CREATE TABLE IF NOT EXISTS tags (post_id INTEGER, tag TEXT, UNIQUE (post_id, tag));
  CREATE TABLE IF NOT EXISTS stats (hits INTEGER);
`);
