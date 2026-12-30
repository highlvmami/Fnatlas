import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type { Edge, FileResult, Impact, SymbolNode } from './model.ts';

/** Biçim değişince eski önbellek atılır; kullanıcı verisi (etki geçmişi, düzen) korunur. */
const CACHE_VERSION = '1';

export interface Stamp {
  mtime: number;
  size: number;
}

export class Store {
  private readonly db: DatabaseSync;
  private readonly q: Record<'putFile' | 'delFile' | 'delSym' | 'delEdge' | 'delFts' | 'putSym' | 'putEdge' | 'putFts' | 'getMeta' | 'putMeta', StatementSync>;

  constructor(file: string) {
    this.db = new DatabaseSync(file, { timeout: 5000 });
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
      CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS impact(id INTEGER PRIMARY KEY, time INTEGER NOT NULL, data TEXT NOT NULL);`);
    const version = this.db.prepare('SELECT value FROM meta WHERE key = ?').get('cache')?.value;
    if (version !== CACHE_VERSION) this.db.exec('DROP TABLE IF EXISTS file; DROP TABLE IF EXISTS symbol; DROP TABLE IF EXISTS edge; DROP TABLE IF EXISTS search;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS file(path TEXT PRIMARY KEY, mtime REAL NOT NULL, size INTEGER NOT NULL, lines INTEGER NOT NULL, analyzed INTEGER NOT NULL, unresolved INTEGER NOT NULL, body TEXT NOT NULL, props TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS symbol(id TEXT PRIMARY KEY, file TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, line INTEGER NOT NULL, end_line INTEGER NOT NULL, parent TEXT, hash TEXT NOT NULL, ord INTEGER NOT NULL) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS symbol_file ON symbol(file);
      CREATE TABLE IF NOT EXISTS edge(src TEXT NOT NULL, dst TEXT NOT NULL, kind TEXT NOT NULL, certain INTEGER NOT NULL, reason TEXT NOT NULL, line INTEGER NOT NULL, count INTEGER NOT NULL, file TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS edge_file ON edge(file);
      CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(id UNINDEXED, file UNINDEXED, text, tokenize='trigram');`);
    this.q = {
      putFile: this.db.prepare('INSERT OR REPLACE INTO file VALUES(?,?,?,?,?,?,?,?)'),
      delFile: this.db.prepare('DELETE FROM file WHERE path = ?'),
      delSym: this.db.prepare('DELETE FROM symbol WHERE file = ?'),
      delEdge: this.db.prepare('DELETE FROM edge WHERE file = ?'),
      delFts: this.db.prepare('DELETE FROM search WHERE file = ?'),
      putSym: this.db.prepare('INSERT OR REPLACE INTO symbol VALUES(?,?,?,?,?,?,?,?,?)'),
      putEdge: this.db.prepare('INSERT INTO edge VALUES(?,?,?,?,?,?,?,?)'),
      putFts: this.db.prepare('INSERT INTO search VALUES(?,?,?)'),
      getMeta: this.db.prepare('SELECT value FROM meta WHERE key = ?'),
      putMeta: this.db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)'),
    };
    this.setMeta('cache', CACHE_VERSION);
  }

  meta = (key: string): string | null => (this.q.getMeta.get(key)?.value as string | undefined) ?? null;
  setMeta = (key: string, value: string): void => void this.q.putMeta.run(key, value);

  save(results: { result: FileResult; stamp: Stamp }[], deleted: string[], fresh = false): void {
    this.db.exec('BEGIN');
    try {
      if (fresh) this.db.exec('DELETE FROM file; DELETE FROM symbol; DELETE FROM edge; DELETE FROM search;');
      else for (const p of [...deleted, ...results.map((r) => r.result.file.path)]) for (const q of [this.q.delFile, this.q.delSym, this.q.delEdge, this.q.delFts]) q.run(p);
      for (const { result: r, stamp } of results) {
        const f = r.file;
        this.q.putFile.run(f.path, stamp.mtime, stamp.size, f.lines, +f.analyzed, f.unresolved, r.bodyHash, JSON.stringify(r.props));
        this.q.putFts.run(f.path, f.path, f.path);
        r.symbols.forEach((s, i) => {
          this.q.putSym.run(s.id, s.file, s.name, s.kind, s.line, s.endLine, s.parent, s.hash, i);
          this.q.putFts.run(s.id, f.path, s.name);
        });
        for (const e of r.edges) this.q.putEdge.run(e.from, e.to, e.kind, +e.certain, e.reason, e.line, e.count, f.path);
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  load(): Map<string, { result: FileResult; stamp: Stamp }> {
    const out = new Map<string, { result: FileResult; stamp: Stamp }>();
    for (const r of this.db.prepare('SELECT * FROM file').all() as any[])
      out.set(r.path, { stamp: { mtime: r.mtime, size: r.size }, result: { file: { path: r.path, lines: r.lines, analyzed: !!r.analyzed, unresolved: r.unresolved }, symbols: [], edges: [], bodyHash: r.body, props: JSON.parse(r.props) } });
    for (const r of this.db.prepare('SELECT * FROM symbol ORDER BY file, ord').all() as any[])
      out.get(r.file)?.result.symbols.push({ id: r.id, file: r.file, name: r.name, kind: r.kind, line: r.line, endLine: r.end_line, parent: r.parent, hash: r.hash } as SymbolNode);
    for (const r of this.db.prepare('SELECT * FROM edge').all() as any[])
      out.get(r.file)?.result.edges.push({ from: r.src, to: r.dst, kind: r.kind, certain: !!r.certain, reason: r.reason, line: r.line, count: r.count } as Edge);
    return out;
  }

  /** Üç harften uzun aramalar dizinden, kısalar baştan eşleşmeyle bulunur. */
  search(text: string, limit = 60): string[] {
    const words = text.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const long = words.filter((w) => [...w].length >= 3), short = words.filter((w) => [...w].length < 3);
    const like = (w: string): string => `%${w.replace(/[\\%_]/g, '\\$&')}%`;
    const where = [...(long.length ? ['search MATCH ?'] : []), ...short.map(() => "text LIKE ? ESCAPE '\\'")].join(' AND ');
    const args = [...(long.length ? [long.map((w) => `"${w.replace(/"/g, '""')}"`).join(' AND ')] : []), ...short.map(like)];
    const first = words[0]!;
    return (this.db.prepare(`SELECT id FROM search WHERE ${where} ORDER BY (text = ? COLLATE NOCASE) DESC, (text LIKE ? ESCAPE '\\') DESC, length(text) LIMIT ?`).all(...args, text.trim(), like(first).slice(1), limit) as { id: string }[]).map((r) => r.id);
  }

  addImpact(i: Omit<Impact, 'id'>): Impact {
    const { lastInsertRowid } = this.db.prepare('INSERT INTO impact(time, data) VALUES(?, ?)').run(i.time, JSON.stringify(i));
    this.db.prepare('DELETE FROM impact WHERE id <= (SELECT max(id) FROM impact) - 200').run();
    return { ...i, id: Number(lastInsertRowid) };
  }
  impacts(limit = 100): Impact[] {
    return (this.db.prepare('SELECT id, data FROM impact ORDER BY id DESC LIMIT ?').all(limit) as { id: number; data: string }[]).map((r) => ({ ...JSON.parse(r.data), id: r.id }));
  }
  clearImpacts = (): void => this.db.exec('DELETE FROM impact');
  close = (): void => this.db.close();
}
