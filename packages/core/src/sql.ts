/** Koddaki SQL metninden tablo ve sütun kullanımı. Veritabanına bağlanılmaz; metnin değişken parçaları HOLE ile gelir. */
export const HOLE = '\u0000';

export type TableMode = 'read' | 'write' | 'define';
export interface ColumnUse {
  /** null: sorguda birden çok tablo var ve sütunun hangisinde olduğu yazmıyor; adaylar among içinde. */
  table: string | null;
  among?: string[];
  /** '*' bütün sütunlar demektir. */
  name: string;
  mode: TableMode;
}
export interface SqlUse {
  tables: { name: string; mode: TableMode }[];
  columns: ColumnUse[];
  /** Tablo adı ya da sorgunun bir bölümü çalışırken belli oluyor; burada görünmeyen tablolar da olabilir. */
  open: boolean;
}

interface Token { t: 'id' | 'quoted' | 'op' | 'other' | 'hole'; v: string }
interface Scope { tables: Map<string, string>; refs: { q: string | null; name: string; mode: TableMode }[]; outer: Scope | null; from: boolean; aliases: Set<string> }

const VERB = /^\s*(?:SELECT|INSERT|UPDATE|DELETE|REPLACE|WITH|CREATE|ALTER|DROP)\b/;
const SHAPE = /^\s*(?:SELECT\b[\s\S]*\bFROM\b|INSERT\s+(?:OR\s+\w+\s+)?INTO\b|UPDATE\b[\s\S]*\bSET\b|DELETE\s+FROM\b|REPLACE\s+INTO\b|WITH\b[\s\S]*\bAS\s*\(|(?:CREATE|ALTER|DROP)\s+(?:\w+\s+)*?(?:TABLE|INDEX|TRIGGER|VIEW)\b)/i;
const PIECE = /\bSELECT\b[\s\S]+?\bFROM\s+[\w"`\[]/;
/** Metin SQL mi? Küçük harfle yazılanlar yalnızca veritabanı çağrısının içindeyse sayılır ("delete from list" bir düğme yazısı olabilir). */
export const looksSql = (text: string, inQuery: boolean): boolean => (SHAPE.test(text) && (inQuery || VERB.test(text))) || PIECE.test(text);

const WORDS = new Set((
  // Yalnızca sorgu içinde geçebilen sözcükler: text, key, date, action gibi adlar sütun olabilir.
  'select from where and or not in is null like between exists case when then else end as on using join inner left right full outer cross natural group by order having limit offset union all distinct intersect except ' +
  'insert into values update set delete replace with recursive default collate nocase asc desc nulls conflict do nothing returning ignore abort fail rollback over partition glob match regexp escape true false cast interval lateral ilike similar current_timestamp current_date'
).split(' '));

function tokens(text: string): Token[] {
  const out: Token[] = [];
  const re = /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"([^"]+)"|`([^`]+)`|\[([A-Za-z_][^\]]*)\]|[$:@?][\w$]*|\d[\w.]*|([\p{L}_][\p{L}\p{N}_$]*)|(\u0000)|(\S)/gu;
  for (const m of text.matchAll(re)) {
    if (m[0].startsWith('--') || m[0].startsWith('/*')) continue;
    const quoted = m[1] ?? m[2] ?? m[3];
    if (quoted !== undefined) out.push({ t: 'quoted', v: quoted });
    else if (m[4] !== undefined) out.push({ t: 'id', v: m[4] });
    else if (m[5] !== undefined) out.push({ t: 'hole', v: HOLE });
    else out.push(m[6] !== undefined ? { t: 'op', v: m[6] } : { t: 'other', v: m[0] });
  }
  return out;
}

export function parseSql(text: string): SqlUse {
  const use: SqlUse = { tables: [], columns: [], open: text.includes(HOLE) };
  const all = tokens(text);
  let part: Token[] = [];
  for (const t of [...all, { t: 'op', v: ';' } as Token])
    if (t.t === 'op' && t.v === ';') (part.length && statement(part, use), (part = []));
    else part.push(t);
  const seen = new Set<string>();
  use.tables = use.tables.filter((t) => { const k = `${t.name}\n${t.mode}`; return !seen.has(k) && !!seen.add(k); });
  use.columns = use.columns.filter((c) => { const k = `${c.table ?? c.among}\n${c.name}\n${c.mode}`; return !seen.has(k) && !!seen.add(k); });
  return use;
}

function statement(ts: Token[], use: SqlUse): void {
  const word = (i: number): string => (ts[i]?.t === 'id' ? ts[i]!.v.toLowerCase() : '');
  const op = (i: number, v: string): boolean => ts[i]?.t === 'op' && ts[i]!.v === v;
  const isName = (i: number): boolean => ts[i]?.t === 'quoted' || (ts[i]?.t === 'id' && !WORDS.has(word(i)));
  /** Tablo adı; `şema.tablo` ise sonuncusu. SQL'de tablo adları büyük/küçük harfe duyarsızdır. */
  const name = (i: number): [string, number] | null => {
    if (!isName(i) && !(ts[i]?.t === 'id' && !/^(?:select|set|where|values|on|if|only)$/.test(word(i)))) return null;
    let j = i;
    while (op(j + 1, '.') && ts[j + 2] && ts[j + 2]!.t !== 'op') j += 2;
    return ts[j]!.t === 'hole' ? null : [ts[j]!.v.toLowerCase(), j + 1];
  };
  const ctes = new Set<string>();
  const table = (n: string, mode: TableMode): void => { if (!ctes.has(n)) use.tables.push({ name: n, mode }); };

  const first = word(0);
  if (first === 'create' || first === 'alter' || first === 'drop') {
    let i = 1;
    while (i < ts.length && !/^(?:table|index|trigger|view)$/.test(word(i))) i++;
    const what = word(i++);
    while (/^(?:if|not|exists|concurrently)$/.test(word(i))) i++;
    if (what === 'index') {
      while (i < ts.length && word(i) !== 'on') i++;
      const t = name(i + 1);
      if (t && first === 'create') table(t[0], 'define');
      return;
    }
    if (what !== 'table') return;
    const t = name(i);
    if (!t) return;
    table(t[0], 'define');
    const column = (k: number): void => { if (ts[k]?.t === 'quoted' || (ts[k]?.t === 'id' && !/^(?:primary|unique|foreign|check|constraint|like|exclude)$/.test(word(k)))) use.columns.push({ table: t[0], name: ts[k]!.v.toLowerCase(), mode: 'define' }); };
    if (first === 'alter') {
      for (let k = t[1]; k < ts.length; k++) if (word(k) === 'add') column(word(k + 1) === 'column' ? (word(k + 2) === 'if' ? k + 5 : k + 2) : k + 1);
      return;
    }
    if (!op(t[1], '(')) return;
    let depth = 0;
    for (let k = t[1]; k < ts.length; k++) {
      if (op(k, '(') && ++depth === 1) column(k + 1);
      else if (op(k, ')') && --depth === 0) break;
      else if (op(k, ',') && depth === 1) column(k + 1);
    }
    return;
  }

  const scope = (outer: Scope | null): Scope => ({ tables: new Map(), refs: [], outer, from: false, aliases: new Set() });
  const close = (s: Scope): void => {
    for (const r of s.refs) {
      if (r.q !== null) {
        let t: string | undefined;
        for (let x: Scope | null = s; x && !t; x = x.outer) t = x.tables.get(r.q);
        if (t && !ctes.has(t)) use.columns.push({ table: t, name: r.name, mode: r.mode });
        continue;
      }
      if (s.aliases.has(r.name)) continue;
      const mine = [...new Set(s.tables.values())].filter((t) => !ctes.has(t));
      if (r.name === '*') for (const t of mine) use.columns.push({ table: t, name: '*', mode: r.mode });
      else if (mine.length === 1 && s.tables.size === 1 && !s.outer) use.columns.push({ table: mine[0]!, name: r.name, mode: r.mode });
      else {
        // İç sorguda sütun dış tablodan da gelebilir.
        const among = new Set(mine);
        for (let x = s.outer; x; x = x.outer) for (const t of x.tables.values()) if (!ctes.has(t)) among.add(t);
        if (among.size) use.columns.push(among.size === 1 ? { table: [...among][0]!, name: r.name, mode: r.mode } : { table: null, among: [...among], name: r.name, mode: r.mode });
      }
    }
  };

  let s = scope(null);
  const stack: { s: Scope; own: boolean }[] = [];
  let expect: TableMode | null = null; // sıradaki ad bir tablo
  let setting = false; // UPDATE … SET listesi
  let i = 0;
  if (first === 'with') {
    for (let k = 1; k < ts.length; k++) if (isName(k) && (word(k + 1) === 'as' || op(k + 1, '('))) {
      let j = k + 1;
      if (op(j, '(')) { while (j < ts.length && !op(j, ')')) j++; j++; }
      if (word(j) === 'as' && (op(j + 1, '(') || /^(?:not|materialized)$/.test(word(j + 1)))) ctes.add(ts[k]!.v.toLowerCase());
    }
  }
  while (i < ts.length) {
    const t = ts[i]!, w = word(i);
    if (op(i, '(')) {
      const sub = /^(?:select|with|values)$/.test(word(i + 1));
      stack.push({ s, own: sub });
      if (sub) (s = scope(s)), (expect = null), (setting = false);
      i++;
      continue;
    }
    if (op(i, ')')) {
      const top = stack.pop();
      if (top) {
        if (top.own) close(s);
        s = top.s;
      }
      // Alt sorgunun takma adı gerçek bir tablo değildir.
      if (top?.own) { if (word(i + 1) === 'as') i++; if (isName(i + 1)) (s.tables.set(ts[i + 1]!.v.toLowerCase(), '\u0001'), ctes.add('\u0001'), i++); }
      i++;
      continue;
    }
    if (expect) {
      if (/^(?:only|lateral|or|ignore|replace|abort|fail|rollback)$/.test(w)) { i++; continue; }
      const mode: TableMode = expect;
      const n = name(i);
      expect = null;
      if (!n) { if (t.t === 'hole') i++; else if (t.t !== 'id') i++; continue; }
      i = n[1];
      if (op(i, '(') && mode === 'read') continue; // tablo döndüren fonksiyon
      table(n[0], mode);
      s.tables.set(n[0], n[0]);
      if (word(i) === 'as') i++;
      if (isName(i)) s.tables.set(ts[i++]!.v.toLowerCase(), n[0]);
      if (mode === 'write' && op(i, '(')) {
        // INSERT INTO t (a, b)
        for (i++; i < ts.length && !op(i, ')'); i++) if (ts[i]!.t === 'id' || ts[i]!.t === 'quoted') use.columns.push({ table: n[0], name: ts[i]!.v.toLowerCase(), mode: 'write' });
        i++;
      }
      if (op(i, ',') && s.from) (expect = mode), i++;
      continue;
    }
    if (w === 'from') { s.from = true; expect = word(i - 1) === 'delete' ? 'write' : 'read'; setting = false; i++; continue; }
    if (w === 'join') { expect = 'read'; i++; continue; }
    if (w === 'into') { expect = 'write'; i++; continue; }
    if (w === 'update') { if (word(i + 1) !== 'set') expect = 'write'; i++; continue; }
    if (w === 'set') { setting = true; i++; continue; }
    if (/^(?:where|group|order|having|limit|on|union|values|returning)$/.test(w)) { setting = false; s.from = false; if (w === 'union') { close(s); s = scope(s.outer); } i++; continue; }
    if (w === 'as') { if (ts[i + 1] && ts[i + 1]!.t !== 'op') { s.aliases.add(ts[i + 1]!.v.toLowerCase()); i += 2; } else i++; continue; }
    if (t.t === 'op' && t.v === '*') {
      if (/^(?:select|distinct|all|returning)$/.test(word(i - 1)) || (op(i - 1, ',') && !stack.at(-1)?.own === !stack.length)) s.refs.push({ q: null, name: '*', mode: 'read' });
      i++;
      continue;
    }
    if (op(i + 1, '.') && (t.t === 'id' || t.t === 'quoted')) {
      const c = ts[i + 2];
      const q = t.v.toLowerCase();
      if (c && q !== 'excluded' && (c.t !== 'op' || c.v === '*') && c.t !== 'hole') s.refs.push({ q, name: c.v.toLowerCase(), mode: 'read' });
      i += 3;
      continue;
    }
    if (isName(i) && !op(i + 1, '(')) {
      const written = setting && op(i + 1, '=') && (word(i - 1) === 'set' || op(i - 1, ','));
      s.refs.push({ q: null, name: t.v.toLowerCase(), mode: written ? 'write' : 'read' });
    }
    i++;
  }
  close(s);
}
