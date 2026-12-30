import path from 'node:path';
import type { Edge, EdgeKind, FileResult, Reason } from '../model.ts';
import type { Def, Ex, Field, Lang, St, T, TypeD, Unit, Use, Val } from './ir.ts';

/** Bir değerin bilinen türü. w: yalnızca ada bakılarak tahmin edildi; ondan çıkan bağlantılar "olası"dır. */
export type Ty =
  /** x: kütüphaneden geldi; hedefi bulunamayan çağrı sayılmaz */
  | { k: 'any'; x?: boolean }
  | { k: 'ext'; n?: string | undefined }
  | { k: 'inst' | 'cls'; d: Type; a?: Ty[] | undefined; w?: boolean | undefined }
  /** many: bir listede ya da sözlükte duran, hangisinin çağrıldığı çalışırken belli olan işlevler */
  | { k: 'fn'; fs: Def[]; on?: Ty | undefined; a?: Ty[] | undefined; w?: boolean | undefined; many?: boolean }
  | { k: 'lam'; ps: Ty[]; r: Ty }
  | { k: 'mod'; m: string }
  | { k: 'list'; of: Ty }
  | { k: 'map'; key: Ty; of: Ty }
  | { k: 'kv'; key: Ty; of: Ty }
  | { k: 'tup'; a: Ty[] }
  /** Task<T>, Lazy<T> gibi içinde tek değer taşıyan kütüphane türü */
  | { k: 'box'; of: Ty; n: string }
  /** Kütüphane koleksiyonunun yöntemi */
  | { k: 'bi'; on: Ty; n: string };
/** Birden çok parçada yazılmış olabilen tür (C# partial, Go'da başka dosyadaki yöntemler). */
export interface Type {
  d: TypeD;
  parts: TypeD[];
  defs: Map<string, Def[]>;
  fields: Map<string, Field & { own: TypeD }>;
  inner: Map<string, Type[]>;
}
interface Hit { ty: Ty; to: { id: string; w?: boolean }[]; n?: string; p: number }
interface Env { v: Map<string, Ty>; up: Env | null; soft?: boolean; glob?: Set<string> }
interface Cx {
  u: Unit;
  from: string;
  td?: Type | undefined;
  env: Env;
  gens: Map<string, Ty>;
  /** Kapalıyken yalnızca tür aranır, bağlantı yazılmaz. */
  rec: Rec | null;
  rets?: Ty[];
  ylds?: Ty[];
  setf?: Map<string, Ty>;
  stat?: boolean;
}
interface Rec { edges: Map<string, Edge>; parent: Map<string, string | null>; missing: number; seen: Set<string> }

const ANY: Ty = { k: 'any' }, LOOSE: Ty = { k: 'any', x: true }, EXT: Ty = { k: 'ext' };
const known = (t: Ty): boolean => t.k !== 'any' && t.k !== 'ext';
const weak = (t: Ty): Ty => (t.k === 'inst' || t.k === 'cls' || t.k === 'fn' ? { ...t, w: true } : t.k === 'list' ? { ...t, of: weak(t.of) } : t);

/** Kütüphane türlerinde de bulunan, ada bakarak eşleştirilmeyecek kadar yaygın yöntem adları. */
const COMMON = new Set(
  ('append add pop get set update items keys values copy clear remove insert extend index count sort reverse join split strip lstrip rstrip replace format encode decode read write close open flush seek tell readline readlines ' +
    'execute executemany fetchone fetchall fetchmany commit rollback cursor connect disconnect send recv start stop run wait cancel result done submit shutdown map filter first last all any one delete save create exists find findall ' +
    'match search sub group groups startswith endswith lower upper title isdigit json text status post put patch head options request info debug warning error exception critical log main setup teardown next iter load loads dump dumps ' +
    'mkdir unlink rename resolve is_file is_dir glob rglob stat touch acquire release put_nowait get_nowait task_done setdefault discard union query session show hide destroy pack grid place config configure bind after quit ' +
    'Add Remove Clear Contains Dispose ToString Equals GetHashCode Close Open Start Stop Run Write WriteLine Read ReadLine Append Insert Invoke Show Hide Save Load Update Create Delete Get Set Send Error String Len Less Swap Lock Unlock Done ' +
    'Select Where Count Sum Any All Min Max First Last Single Skip Take Concat Except Union Zip Average Aggregate StartsWith EndsWith Substring Trim Split Join Replace IndexOf Insert').split(' '),
);
const SAME = /^(?:Where|OrderBy|OrderByDescending|ThenBy|ThenByDescending|Order|Take|Skip|TakeLast|SkipLast|TakeWhile|SkipWhile|ToList|ToArray|ToHashSet|ToImmutableArray|ToImmutableList|ToObservableCollection|AsEnumerable|AsQueryable|AsParallel|AsReadOnly|AsSpan|AsMemory|Distinct|DistinctBy|Reverse|Concat|Append|Prepend|Union|Except|Intersect|FindAll|GetRange|Slice|DefaultIfEmpty|copy|GetEnumerator|ToFrozenSet|ConfigureAwait|WithCancellation|union|difference|intersection)$/;
const ONE = /^(?:First|FirstOrDefault|Last|LastOrDefault|Single|SingleOrDefault|ElementAt|ElementAtOrDefault|Find|FindLast|MinBy|MaxBy|Min|Max|Pop|Peek|Dequeue|pop|popleft|GetValueOrDefault|GetOrAdd|AddOrUpdate|get|setdefault|\w+Async)$/;

export class World {
  readonly units = new Map<string, Unit>();
  readonly lang: Lang;
  private files: ReadonlySet<string> = new Set();
  private readonly read: (f: string) => string;
  private fresh = false;
  // Go: klasör → adlar. C#: ad alanı → adlar.
  private spaces = new Map<string, { types: Map<string, Type[]>; defs: Map<string, Def[]>; vals: Map<string, Val>; files: string[] }>();
  private typeOf = new Map<TypeD, Type>();
  private methods = new Map<string, Def[]>();
  private exts = new Map<string, Def[]>();
  private globals: Use[] = [];
  private mods: { name: string; dir: string }[] = [];
  private ifaces: Type[] = [];
  private memo = new Map<object, Ty>();
  private selfs = new Map<Type, Map<string, Ty>>();
  private busy = new Set<object>();
  private depth = 0;

  constructor(lang: Lang, read: (f: string) => string) {
    this.lang = lang;
    this.read = read;
  }
  setFiles(files: ReadonlySet<string>): void {
    this.files = files;
    this.fresh = false;
  }
  set(u: Unit): void { this.units.set(u.file, u); this.fresh = false; }
  delete(f: string): void { this.units.delete(f); this.fresh = false; }

  private index(): void {
    if (this.fresh) return;
    this.fresh = true;
    this.spaces = new Map(); this.typeOf = new Map(); this.methods = new Map(); this.exts = new Map(); this.memo = new Map(); this.selfs = new Map(); this.busy = new Set();
    this.globals = []; this.ifaces = []; this.names = null;
    if (this.lang === 'go') this.mods = [...this.files].filter((f) => /(?:^|\/)go\.mod$/.test(f)).flatMap((f) => { const m = /^\s*module\s+"?([^\s"]+)/m.exec(this.read(f)); const dir = path.posix.dirname(f); return m ? [{ name: m[1]!, dir: dir === '.' ? '' : dir }] : []; }).sort((a, b) => b.name.length - a.name.length);
    const units = [...this.units.values()].sort((a, b) => (a.file < b.file ? -1 : 1));
    for (const u of units) {
      this.globals.push(...u.uses.filter((x) => x.global));
      for (const d of u.types) {
        const s = this.space(this.spaceOf(u, d), u.file);
        const same = d.outer ? this.typeOf.get(d.outer)!.inner : s.types;
        const list = same.get(d.n) ?? [];
        let t = this.lang === 'csharp' ? list.find((x) => x.d.gens.length === d.gens.length && x.d.kind === d.kind) : undefined;
        if (!t) (t = { d, parts: [], defs: new Map(), fields: new Map(), inner: new Map() }), same.set(d.n, this.lang === 'python' ? [t] : [...list, t]);
        // Üretilen parça (Designer, .g.cs) türün kendisi sayılmaz.
        else if (/\.(?:designer|g|generated)\.cs$/i.test(t.d.file) || (!t.d.bases.length && d.bases.length)) t.d = d;
        t.parts.push(d);
        this.typeOf.set(d, t);
        for (const f of d.fields) if (!t.fields.has(f.n) || (!t.fields.get(f.n)!.t && f.t)) t.fields.set(f.n, { ...f, own: d });
        for (const x of d.defs) this.method(t, x);
        if (d.kind === 'interface' && d.defs.length) this.ifaces.push(t);
      }
    }
    for (const u of units) {
      if (this.lang === 'csharp') continue;
      const s = this.space(this.spaceOf(u), u.file);
      for (const d of u.defs) {
        const t = d.recv ? s.types.get(d.recv)?.[0] : undefined;
        if (t) (d.own = t.d), this.method(t, d);
        else if (!d.recv) s.defs.set(d.n, [d]);
      }
      for (const v of u.vals) if (!s.vals.has(v.n)) s.vals.set(v.n, v);
    }
  }
  private method(t: Type, d: Def): void {
    if (this.lang === 'python' && !d.prop && t.defs.get(d.n)?.[0]?.prop && /~\d+$/.test(d.id)) return;
    t.defs.set(d.n, [...(t.defs.get(d.n) ?? []).filter((x) => this.lang === 'csharp' || x.prop !== true), d]);
    if (d.ext) this.exts.set(d.n, [...(this.exts.get(d.n) ?? []), d]);
    else if (!d.prop) this.methods.set(d.n, [...(this.methods.get(d.n) ?? []), d]);
  }
  private spaceOf(u: Unit, d?: TypeD): string {
    if (this.lang === 'csharp') return d?.ns ?? u.pkg;
    if (this.lang === 'python') return u.file + (d?.ns ? `|${d.ns}` : '');
    return path.posix.dirname(u.file) + (/_test$/.test(u.pkg) ? '|test' : '');
  }
  private space(k: string, file?: string): { types: Map<string, Type[]>; defs: Map<string, Def[]>; vals: Map<string, Val>; files: string[] } {
    let s = this.spaces.get(k);
    if (!s) this.spaces.set(k, (s = { types: new Map(), defs: new Map(), vals: new Map(), files: [] }));
    if (file && s.files.at(-1) !== file) s.files.push(file);
    return s;
  }

  // ---- Adların karşılığı ----

  /** Python: noktalı adın dosyası ya da klasörü (uzantısız yol). */
  private module(from: string, name: string): string | null {
    const has = (p: string): boolean => this.files.has(`${p}.py`) || this.files.has(p ? `${p}/__init__.py` : '__init__.py') || this.spaceDirs().has(p);
    const dots = /^\.*/.exec(name)![0].length, rest = name.slice(dots).split('.').filter(Boolean).join('/');
    const here = path.posix.dirname(from);
    if (dots) {
      let d = here;
      for (let i = 1; i < dots; i++) d = path.posix.dirname(d);
      const p = path.posix.normalize(path.posix.join(d, rest)).replace(/^\.$|\/$/, '');
      return has(p) ? p : null;
    }
    // Paketin içindeki dosyada mutlak ad, paketin üst klasöründen başlar.
    let top = here;
    while (top !== '.' && this.files.has(`${top}/__init__.py`)) top = path.posix.dirname(top);
    const tried = new Set<string>();
    for (let d = top; ; d = path.posix.dirname(d)) {
      for (const base of [d, d === '.' ? 'src' : `${d}/src`]) {
        const p = base === '.' ? rest : `${base}/${rest}`;
        if (tried.has(p)) continue;
        tried.add(p);
        if (this.files.has(`${p}.py`) || this.files.has(`${p}/__init__.py`) || (rest.includes('/') ? false : this.spaceDirs().has(p) && ![...this.files].some((f) => f === `${p}.py`) && this.pyDir(p))) return p;
      }
      if (d === '.') return null;
    }
  }
  private dirs: { of: ReadonlySet<string>; set: Set<string> } | null = null;
  private spaceDirs(): Set<string> {
    if (this.dirs?.of === this.files) return this.dirs.set;
    const set = new Set<string>();
    for (const f of this.files) if (f.endsWith('.py')) for (let d = path.posix.dirname(f); d !== '.' && !set.has(d); d = path.posix.dirname(d)) set.add(d);
    this.dirs = { of: this.files, set };
    return set;
  }
  private pyDir = (p: string): boolean => this.spaceDirs().has(p);
  private moduleFile = (m: string): string | null => (this.files.has(`${m}.py`) ? `${m}.py` : this.files.has(m ? `${m}/__init__.py` : '__init__.py') ? (m ? `${m}/__init__.py` : '__init__.py') : null);

  /** Python modülünün verdiği ad; yeniden dışa verilenler izlenir. */
  private inModule(m: string, n: string, p: number, seen = new Set<string>()): Hit | null {
    const f = this.moduleFile(m);
    if (seen.has(`${m}|${n}`)) return null;
    seen.add(`${m}|${n}`);
    if (f) {
      const s = this.spaces.get(f), u = this.units.get(f);
      const own = s && this.inSpace(s, n, p);
      if (own) return own;
      for (const x of u?.uses ?? []) {
        if (x.star) { const t = this.module(f, x.path); const r = t !== null && this.inModule(t, n, p, seen); if (r) return r; }
        else if (this.bound(x) === n) return this.use(f, x, p, seen);
      }
    }
    const sub = m ? `${m}/${n}` : n;
    return this.moduleFile(sub) || this.spaceDirs().has(sub) ? { ty: { k: 'mod', m: sub }, to: [], p } : null;
  }
  private inSpace(s: { types: Map<string, Type[]>; defs: Map<string, Def[]>; vals: Map<string, Val> }, n: string, p: number): Hit | null {
    const t = s.types.get(n)?.[0], d = s.defs.get(n), v = s.vals.get(n);
    return t ? { ty: { k: 'cls', d: t }, to: [{ id: t.d.id }], p } : d ? { ty: { k: 'fn', fs: d }, to: [], p } : v ? { ty: this.valTy(v), to: [{ id: v.id }], p } : null;
  }
  private bound = (u: Use): string => u.as || (u.name ?? u.path.split('.')[0]!);
  private use(file: string, x: Use, p: number, seen?: Set<string>): Hit {
    const m = this.module(file, x.name || x.as ? x.path : x.path.split('.')[0]!);
    if (m === null) return { ty: LOOSE, to: [], p };
    return x.name ? (this.inModule(m, x.name, p, seen) ?? { ty: ANY, to: [], p }) : { ty: { k: 'mod', m }, to: [], p };
  }
  /** Go: içe aktarılan yolun repodaki klasörü. */
  private goDir(p: string): string | null {
    for (const m of this.mods) if (p === m.name || p.startsWith(m.name + '/')) return path.posix.join(m.dir || '.', p.slice(m.name.length + 1)) || '.';
    return null;
  }
  private goUse(u: Unit, n: string): Use | undefined {
    return u.uses.find((x) => {
      if (x.as) return x.as === n;
      const dir = this.goDir(x.path), first = dir !== null ? this.spaces.get(dir)?.files.map((f) => this.units.get(f)!.pkg).find((k) => !k.endsWith('_test')) : undefined;
      return (first ?? x.path.split('/').findLast((s) => !/^v\d+$/.test(s))?.replace(/^go-|\.v\d+$/g, '')) === n;
    });
  }
  /** C#: dosyada görünen ad alanları, içten dışa. */
  private visible(u: Unit, ns: string): string[] {
    const own: string[] = [];
    for (let n = ns; n; n = n.includes('.') ? n.slice(0, n.lastIndexOf('.')) : '') own.push(n);
    const uses = [...u.uses, ...this.globals].filter((x) => !x.st && !x.as).flatMap((x) => [x.path, ...own.map((o) => `${o}.${x.path}`)]);
    return [...own, '', ...uses];
  }
  private csType(cx: Cx, n: string[], arity: number): Type | null {
    const pick = (l: Type[] | undefined): Type | null => (l ? (l.find((x) => x.d.gens.length === arity) ?? l[0]!) : null);
    const deep = (t: Type | null, rest: string[]): Type | null => rest.reduce<Type | null>((x, r) => (x ? pick(this.innerOf(x, r)) : null), t);
    for (let t = cx.td; t; t = t.d.outer && this.typeOf.get(t.d.outer)) {
      const r = deep(pick(this.innerOf(t, n[0]!)), n.slice(1));
      if (r) return r;
    }
    const ns = cx.td?.d.ns ?? cx.u.pkg;
    const alias = [...cx.u.uses, ...this.globals].find((x) => x.as === n[0]);
    if (alias) n = [...alias.path.split('.'), ...n.slice(1)];
    const levels = ns ? ns.split('.').length + 1 : 1;
    for (const [at, v] of this.visible(cx.u, ns).entries()) {
      for (let i = n.length - 1; i >= 0; i--) {
        const space = [v, ...n.slice(0, i)].filter(Boolean).join('.');
        const r = deep(pick(this.spaces.get(space)?.types.get(n[i]!)), n.slice(i + 1));
        if (r) return r;
      }
      // İçteki ad alanı, using ile gelen aynı adlı türü gizler.
      if (at < levels && this.isSpace(v ? `${v}.${n[0]}` : n[0]!)) return null;
    }
    return null;
  }
  private innerOf(t: Type, n: string, seen = new Set<Type>()): Type[] | undefined {
    if (seen.has(t)) return undefined;
    seen.add(t);
    const own = t.inner.get(n);
    if (own) return own;
    for (const b of this.bases(t)) { const r = b.k === 'inst' ? this.innerOf(b.d, n, seen) : undefined; if (r) return r; }
    return undefined;
  }
  private basesMemo = new WeakMap<Type, Ty[]>();
  private bases(t: Type): Ty[] {
    let b = this.basesMemo.get(t);
    if (!b) {
      this.basesMemo.set(t, []);
      b = t.parts.flatMap((d) => { const cx = this.quiet(d); if (cx.td?.d.outer) cx.td = this.typeOf.get(cx.td.d.outer); else if (this.lang === 'csharp') delete cx.td; return d.bases.map((x) => this.type(x, cx)); });
      this.basesMemo.set(t, b);
    }
    return b;
  }
  private quiet(d: { file: string } & Partial<TypeD>, own?: TypeD): Cx {
    const td = own ? this.typeOf.get(own) : 'defs' in d ? this.typeOf.get(d as TypeD) : undefined;
    return { u: this.units.get(d.file)!, from: '', td, env: { v: new Map(), up: null }, gens: this.gensOf(td), rec: null };
  }
  private gensOf(td: Type | undefined): Map<string, Ty> {
    const m = new Map<string, Ty>();
    for (let t = td; t; t = t.d.outer && this.typeOf.get(t.d.outer)) for (const g of t.d.gens) if (!m.has(g.n)) m.set(g.n, ANY);
    return m;
  }

  // ---- Türler ----

  /** Yazılan türün değeri. Kayıt açıksa geçen her tür için bağlantı yazılır. */
  private type(t: T, cx: Cx): Ty {
    const a = (i: number): Ty => (t.a?.[i] ? this.type(t.a[i]!, cx) : ANY);
    switch (t.n[0]) {
      case '*list': return { k: 'list', of: a(0) };
      case '*map': return { k: 'map', key: a(0), of: a(1) };
      case '*tup': return { k: 'tup', a: (t.a ?? []).map((x) => this.type(x, cx)) };
      case '*fn': { const all = (t.a ?? []).map((x) => this.type(x, cx)); return { k: 'lam', ps: all.slice(0, -1), r: all.at(-1) ?? ANY }; }
      case '*cls': { const x = a(0); return x.k === 'inst' ? { ...x, k: 'cls' } : ANY; }
      case '*any': return ANY;
      case '*ext': case '*none': for (const x of t.a ?? []) this.type(x, cx); return { k: 'ext', n: t.n[1] };
    }
    if (t.n.length === 1) {
      const g = cx.gens.get(t.n[0]!);
      if (g) return g;
      if (t.n[0] === 'Self' && this.lang === 'python' && cx.td) return { k: 'inst', d: cx.td };
    }
    const d = this.findType(t, cx);
    const args = t.a?.map((x) => this.type(x, cx));
    if (d) {
      this.hit(cx, d.d.id, 'type', true, t.p);
      if (t.n.length > 1 && this.lang !== 'go') for (let o = d.d.outer; o; o = o.outer) this.hit(cx, this.typeOf.get(o)!.d.id, 'type', true, t.p);
      return { k: 'inst', d, ...(args ? { a: args } : {}) };
    }
    const l = t.n.at(-1)!;
    if (args && l === 'KeyValuePair') return { k: 'kv', key: args[0]!, of: args[1] ?? ANY };
    if (args?.[0] && this.lang === 'csharp') return { k: 'box', of: args[0], n: l };
    return this.lang === 'python' ? LOOSE : { k: 'ext', n: l };
  }
  private findType(t: T, cx: Cx): Type | null {
    if (this.lang === 'csharp') {
      const r = this.csType(cx, t.n, t.a?.length ?? 0);
      const l = t.n.at(-1)!;
      return r ?? (l.endsWith('Attribute') ? this.csType(cx, [...t.n.slice(0, -1), l.slice(0, -9)], 0) : null);
    }
    if (this.lang === 'go') {
      if (t.n.length === 1) return this.env(cx.env, t.n[0]!) ? null : (this.spaces.get(this.spaceOf(cx.u))?.types.get(t.n[0]!)?.[0] ?? this.dots(cx.u, (s) => s.types.get(t.n[0]!)?.[0]) ?? null);
      const u = this.goUse(cx.u, t.n[0]!), dir = u && this.goDir(u.path);
      return (dir != null && this.spaces.get(dir)?.types.get(t.n[1]!)?.[0]) || null;
    }
    const quiet = { ...cx, rec: null };
    let h: Hit = this.name(t.n[0]!, t.p, quiet);
    for (const n of t.n.slice(1)) h = this.member(h.ty, n, t.p, quiet);
    return h.ty.k === 'cls' ? h.ty.d : null;
  }
  private dots<R>(u: Unit, f: (s: { types: Map<string, Type[]>; defs: Map<string, Def[]>; vals: Map<string, Val> }) => R | null | undefined): R | null {
    for (const x of u.uses) if (x.star) { const d = this.goDir(x.path), s = d !== null && this.spaces.get(d), r = s && f(s); if (r) return r; }
    return null;
  }
  /** Go: `type Liste []Kayit` gibi adlandırılmış türün altındaki tür. */
  private under(t: Ty): Ty {
    for (let i = 0; i < 5 && t.k === 'inst' && t.d.d.t; i++) {
      const cx = this.quiet(t.d.d);
      t.d.d.gens.forEach((g, j) => cx.gens.set(g.n, (t as { a?: Ty[] }).a?.[j] ?? ANY));
      t = this.type(t.d.d.t, cx);
    }
    return t;
  }
  private bindGens(t: Ty, cx: Cx, td = t.k === 'inst' || t.k === 'cls' ? t.d : undefined): void {
    if ((t.k === 'inst' || t.k === 'cls') && td) td.d.gens.forEach((g, i) => cx.gens.set(g.n, t.a?.[i] ?? ANY));
  }
  private valTy(v: Val): Ty {
    return this.once(v, () => {
      const cx = this.quiet({ file: v.id.slice(0, v.id.indexOf('#')) });
      const t = v.t ? this.type(v.t, cx) : v.v ? this.ev(v.v, cx) : ANY;
      return !v.t && v.how === 'tuple' ? this.part(t, v.i) : t;
    });
  }
  private once(key: object, f: () => Ty): Ty {
    const have = this.memo.get(key);
    if (have) return have;
    if (this.busy.has(key) || this.depth > 40) return ANY;
    this.busy.add(key);
    this.depth++;
    const t = f();
    this.depth--;
    this.busy.delete(key);
    this.memo.set(key, t);
    return t;
  }
  private fieldTy(t: Type, f: Field & { own: TypeD }, on?: Ty): Ty {
    if (!f.t && !f.v) return ANY;
    const make = (): Ty => {
      const cx = this.quiet(f.own);
      if (on) this.bindGens(on, cx, t);
      return f.t ? this.type(f.t, cx) : this.ev(f.v!, cx);
    };
    return on && (on.k === 'inst' || on.k === 'cls') && on.a ? make() : this.once(f, make);
  }
  /** Python: yöntemlerin içinde self.ad = … ile verilen alanların türü. */
  private selfFields(t: Type): Map<string, Ty> {
    const have = this.selfs.get(t);
    if (have) return have;
    const out = new Map<string, Ty>();
    this.selfs.set(t, out);
    const has = (b: St[]): boolean => b.some((s) => s.k === 'setf' || (s.k === 'blk' && has(s.b)));
    for (const d of [...t.d.loose, ...t.d.defs]) if (d.self && has(d.b)) { const cx = this.quiet(d, t.d); cx.setf = out; this.run(d, cx); }
    return out;
  }
  private ret(d: Def, on?: Ty, bound?: Map<string, Ty>): Ty {
    const make = (): Ty => {
      const cx = this.quiet(d, d.own);
      const home = d.own && this.typeOf.get(d.own);
      if (on && home && (on.k === 'inst' || on.k === 'cls') && on.d === home) this.bindGens(on, cx, home);
      if (d.recv && on && (on.k === 'inst') && d.gens) d.gens.forEach((g, i) => cx.gens.set(g.n, on.a?.[i] ?? ANY));
      else for (const g of d.gens ?? []) cx.gens.set(g.n, bound?.get(g.n) ?? ANY);
      const manager = d.pre.some((x) => (x.k === 'id' || x.k === 'mem') && /^(?:async)?contextmanager$|^fixture$/.test(x.n));
      if (d.r) { if (d.r.n[0] === 'Self' && on?.k === 'inst') return on; const r = this.type(d.r, cx); return manager && r.k === 'list' ? r.of : r; }
      if (this.lang !== 'python') return EXT;
      cx.rets = []; cx.ylds = [];
      this.run(d, cx);
      if (cx.ylds.length) { const y = cx.ylds.find(known) ?? ANY; return manager ? y : { k: 'list', of: y }; }
      return cx.rets.length ? this.join(cx.rets) : EXT;
    };
    return (on && (on.k === 'inst' || on.k === 'cls') && on.a) || bound?.size || d.r?.n[0] === 'Self' ? make() : this.once(d, make);
  }

  // ---- Üyeler ----

  private find(t: Type, n: string, seen = new Set<Type>()): { t: Type; defs?: Def[]; field?: Field & { own: TypeD } } | null {
    if (seen.has(t)) return null;
    seen.add(t);
    const defs = t.defs.get(n), field = t.fields.get(n);
    if (defs) return { t, defs };
    if (field) return { t, field };
    for (const b of this.bases(t)) if (b.k === 'inst') { const r = this.find(b.d, n, seen); if (r) return r; }
    return null;
  }
  /** Üst türlerinden biri repoda yoksa, bulunamayan üye oradan geliyor olabilir. */
  private open(t: Type, seen = new Set<Type>()): boolean {
    if (seen.has(t)) return false;
    seen.add(t);
    return this.bases(t).some((b) => (b.k === 'inst' ? this.open(b.d, seen) : true));
  }
  private is(t: Type, base: Type, seen = new Set<Type>()): boolean {
    if (t === base) return true;
    if (seen.has(t)) return false;
    seen.add(t);
    return this.bases(t).some((b) => b.k === 'inst' && this.is(b.d, base, seen));
  }
  private member(o: Ty, n: string, p: number, cx: Cx): Hit {
    const none = (ty: Ty): Hit => ({ ty, to: [], n, p });
    switch (o.k) {
      case 'any': return none(o);
      case 'ext': return this.lang === 'csharp' ? (this.extension(o, n, p, cx) ?? none(EXT)) : none(this.lang === 'python' ? LOOSE : EXT);
      case 'mod': {
        if (this.lang === 'python') return this.inModule(o.m, n, p) ?? none(LOOSE);
        if (this.lang === 'go') { const s = this.spaces.get(o.m); return (s && this.inSpace(s, n, p)) ?? none(EXT); }
        const t = this.spaces.get(o.m)?.types.get(n)?.[0], sub = `${o.m}.${n}`;
        return t ? { ty: { k: 'cls', d: t }, to: [{ id: t.d.id }], p } : none(this.isSpace(sub) ? { k: 'mod', m: sub } : EXT);
      }
      case 'inst': case 'cls': {
        const r = this.find(o.d, n), w = o.w ? { w: true } : {};
        if (r?.field) {
          const own = r.field.own;
          const ty = this.fieldTy(r.t, r.field, o), late = !known(ty) && this.lang === 'python' ? this.selfFields(r.t).get(n) : undefined;
          return { ty: late ?? (o.w ? weak(ty) : ty), to: [{ id: own.id, ...w }], n, p };
        }
        if (r?.defs) {
          const d = r.defs[0]!;
          if (d.prop) { const ty = this.ret(d, o); return { ty: o.w ? weak(ty) : ty, to: r.defs.map((x) => ({ id: x.id, ...w })).slice(0, 1), n, p }; }
          const all = this.lang === 'csharp' ? this.overloads(o.d, n) : r.defs;
          return { ty: { k: 'fn', fs: all, on: o, ...w }, to: [], n, p };
        }
        if (this.lang === 'python') {
          for (const t of this.line(o.d)) { const f = this.selfFields(t).get(n); if (f) return { ty: o.w ? weak(f) : f, to: [{ id: t.d.id, ...w }], n, p }; }
          return none(LOOSE);
        }
        if (this.lang === 'csharp') {
          if (o.k === 'cls') { const i = this.innerOf(o.d, n)?.[0]; if (i) return { ty: { k: 'cls', d: i }, to: [{ id: i.d.id }], p }; }
          const x = this.extension(o, n, p, cx);
          if (x) return x;
        }
        const un = this.under(o);
        return un === o ? none(EXT) : this.member(un, n, p, cx);
      }
      case 'list': case 'map':
        if (this.lang === 'csharp') { const x = this.extension(o, n, p, cx); if (x) return x; }
        if (o.k === 'map' && this.lang === 'csharp' && (n === 'Keys' || n === 'Values')) return none({ k: 'list', of: n === 'Keys' ? o.key : o.of });
        return none(this.lang === 'go' ? EXT : { k: 'bi', on: o, n });
      case 'kv': return none(n === 'Key' ? o.key : n === 'Value' ? o.of : EXT);
      case 'box': return (this.lang === 'csharp' && this.extension(o, n, p, cx)) || none(/^(?:Value|Result|Target|Current)$/.test(n) ? o.of : /^(?:ConfigureAwait|WaitAsync)$/.test(n) ? { k: 'lam', ps: [], r: o } : EXT);
      case 'tup': { const i = /^Item(\d)$/.exec(n); return none(i ? (o.a[+i[1]! - 1] ?? EXT) : EXT); }
      case 'lam': return none(n === 'Invoke' ? o : EXT);
      default: return none(EXT);
    }
  }
  private names: Set<string> | null = null;
  private isSpace(m: string): boolean {
    if (!this.names) { this.names = new Set(); for (const k of this.spaces.keys()) for (let n = k; n; n = n.includes('.') ? n.slice(0, n.lastIndexOf('.')) : '') this.names.add(n); }
    return this.names.has(m);
  }
  /** Türün kendisi ve repodaki bütün üstleri. */
  private line(t: Type, seen = new Set<Type>()): Type[] {
    if (seen.has(t)) return [];
    seen.add(t);
    return [t, ...this.bases(t).flatMap((b) => (b.k === 'inst' ? this.line(b.d, seen) : []))];
  }
  private overloads(t: Type, n: string): Def[] {
    const out: Def[] = [];
    for (const x of this.line(t)) for (const d of x.defs.get(n) ?? []) if (!d.prop && !out.some((o) => o.ps.length === d.ps.length && o.ps.every((q, i) => q.t?.n.at(-1) === d.ps[i]!.t?.n.at(-1)))) out.push(d);
    return out;
  }
  private extension(o: Ty, n: string, p: number, cx: Cx): Hit | null {
    const all = this.exts.get(n);
    if (!all) return null;
    const see = new Set(this.visible(cx.u, cx.td?.d.ns ?? cx.u.pkg));
    let sure = true;
    const fits = all.filter((d) => {
      if (!see.has(d.own!.ns)) return false;
      const t = d.ps[0]?.t;
      if (!t) return false;
      if (d.gens?.some((g) => g.n === t.n[0])) return true;
      const want = this.type(t, this.quiet(d, d.own));
      if (o.k === 'inst' && want.k === 'inst') return this.is(o.d, want.d);
      if (o.k === 'inst') return want.k === 'ext' && this.open(o.d) ? ((sure = false), true) : want.k === 'ext' && want.n === 'object';
      if (o.k === want.k && o.k !== 'ext') return true;
      if (o.k === 'ext' && want.k === 'ext') { if (o.n !== want.n) sure = false; return !(o.n && want.n && PLAIN.test(o.n)) || o.n === want.n; }
      return false;
    });
    // Koleksiyonun kendi yöntemi varsa o çağrılır; hangi tür olduğu bilinmediği için kesin denmez.
    if ((o.k === 'list' || o.k === 'map') && LISTOWN.test(n)) sure = false;
    return fits.length ? { ty: { k: 'fn', fs: fits, on: { k: 'ext', n: '*' }, ...(sure ? {} : { w: true }) }, to: [], n, p } : null;
  }

  // ---- İfadeler ----

  private env(e: Env | null, n: string): Ty | undefined {
    for (; e; e = e.up) { if (e.glob?.has(n)) return undefined; const t = e.v.get(n); if (t) return t; }
    return undefined;
  }
  private name(n: string, p: number, cx: Cx): Hit {
    const none = (ty: Ty): Hit => ({ ty, to: [], n, p });
    const l = this.env(cx.env, n);
    if (l) return none(l);
    if (this.lang === 'python') {
      for (let f = cx.from; f; f = f.includes('.') ? f.slice(0, f.lastIndexOf('.')) : '') { const t = this.spaces.get(`${cx.u.file}|${f}`)?.types.get(n)?.[0]; if (t) return { ty: { k: 'cls', d: t }, to: [{ id: t.d.id }], p }; }
      const h = this.inModule(cx.u.file.replace(/(?:\/|^)__init__\.py$|\.py$/, ''), n, p);
      // Kendi klasöründeki aynı adlı dosya, içe aktarılmadan görünmez.
      return h && (h.ty.k !== 'mod' || cx.u.uses.some((x) => this.bound(x) === n)) ? { ...h, n } : none({ k: 'ext', n: `=${n}` });
    }
    if (this.lang === 'go') {
      if (cx.gens.has(n)) return none(ANY);
      const s = this.spaces.get(this.spaceOf(cx.u)), h = (s && this.inSpace(s, n, p)) ?? this.dots(cx.u, (x) => this.inSpace(x, n, p));
      if (h) return h;
      const u = this.goUse(cx.u, n), dir = u && this.goDir(u.path);
      return none(dir != null && this.spaces.has(dir) ? { k: 'mod', m: dir } : EXT);
    }
    for (let t = cx.td; t; t = t.d.outer && this.typeOf.get(t.d.outer)) {
      const h = this.find(t, n);
      if (h) return this.member({ k: 'inst', d: t }, n, p, cx);
    }
    const t = this.csType(cx, [n], 0);
    if (t) return { ty: { k: 'cls', d: t }, to: [{ id: t.d.id }], p };
    for (const x of [...cx.u.uses, ...this.globals]) if (x.st) { const s = this.csType({ ...cx, td: undefined }, x.path.split('.'), 0), h = s && this.find(s, n); if (h) return this.member({ k: 'cls', d: s }, n, p, cx); }
    const own = cx.td?.d.ns ?? cx.u.pkg;
    for (let v = own; ; v = v.includes('.') ? v.slice(0, v.lastIndexOf('.')) : '') { const m = v ? `${v}.${n}` : n; if (this.isSpace(m)) return none({ k: 'mod', m }); if (!v) break; }
    return none(EXT);
  }
  private look(e: Ex, cx: Cx): Hit {
    if (e.k === 'id') {
      const h = this.name(e.n, e.p, cx);
      return e.a && h.ty.k === 'fn' ? { ...h, ty: { ...h.ty, a: e.a.map((x) => this.type(x, cx)) } } : (e.a?.forEach((x) => this.type(x, cx)), h);
    }
    if (e.k === 'mem') {
      let o = this.ev(e.o, cx, true);
      let h = this.member(o, e.n, e.p, cx);
      // C#: özelliğin adı türün adıyla aynıysa (Renk Renk), statik üye türde aranır.
      if (this.lang === 'csharp' && e.o.k === 'id' && !h.to.length && h.ty.k === 'ext' && o.k !== 'cls') {
        const t = this.csType(cx, [e.o.n], 0);
        if (t) { const x = this.member({ k: 'cls', d: t }, e.n, e.p, cx); if (x.to.length || x.ty.k === 'fn') (h = x), (o = { k: 'cls', d: t }), this.hit(cx, t.d.id, 'ref', true, e.o.p); }
      }
      const a = e.a?.map((x) => this.type(x, cx));
      return a && h.ty.k === 'fn' ? { ...h, ty: { ...h.ty, a } } : a && h.ty.k === 'ext' ? { ...h, ty: { k: 'bi', on: { k: 'tup', a }, n: e.n } } : h;
    }
    return { ty: this.ev(e, cx), to: [], p: 0 };
  }
  private refs(h: Hit, cx: Cx): void {
    if (h.ty.k === 'fn') for (const f of h.ty.fs.slice(0, 5)) this.hit(cx, f.id, 'ref', !h.ty.w && h.ty.fs.length === 1, h.p);
    else for (const t of h.to) this.hit(cx, t.id, 'ref', !t.w, h.p);
  }
  private part(t: Ty, i: number): Ty {
    if (t.k === 'tup') return t.a[i] ?? EXT;
    if (t.k === 'kv') return i ? t.of : t.key;
    if (this.lang === 'go') return i ? EXT : t;
    if (t.k === 'list') return t.of;
    if (t.k === 'inst' && this.lang === 'csharp') { const c = t.d.parts.flatMap((d) => d.fields); return c[i] ? this.fieldTy(t.d, t.d.fields.get(c[i]!.n)!) : ANY; }
    return t.k === 'ext' ? EXT : ANY;
  }
  private each(t: Ty): Ty {
    t = this.under(t);
    if (t.k === 'list') return t.of;
    if (t.k === 'map') return this.lang === 'csharp' ? { k: 'kv', key: t.key, of: t.of } : t.key;
    if (t.k === 'box') return t.of;
    if (t.k === 'bi') return this.each(this.builtin(t.on, t.n, [], []));
    if (t.k === 'inst') {
      const it = this.find(t.d, this.lang === 'python' ? '__iter__' : 'GetEnumerator');
      if (it?.defs) return this.each(this.ret(it.defs[0]!, t));
      for (const b of this.bases(t.d)) if (b.k !== 'ext' && b.k !== 'any') { const e = this.each(b); if (known(e)) return e; }
      return ANY;
    }
    return t.k === 'tup' ? (t.a.find(known) ?? ANY) : t;
  }
  /** Birkaç olası değerin ortak türü; ortaklık yoksa bilinmiyor sayılır. */
  private join(all: Ty[]): Ty {
    const ok = all.filter(known), a = ok[0];
    if (!a) return all.find((x) => x.k === 'any') ?? all[0] ?? ANY;
    if (ok.every((x) => x.k === 'fn')) { const fs = [...new Set(ok.flatMap((x) => (x as { fs: Def[] }).fs))]; return fs.length > (a as { fs: Def[] }).fs.length ? { k: 'fn', fs, w: true, many: true } : a; }
    if (a.k === 'inst' || a.k === 'cls') {
      if (ok.every((x) => x.k === a.k && x.d === a.d)) return ok.find((x) => !(x as { w?: boolean }).w) ?? a;
      return ok.find((x) => x.k === a.k && ok.every((y) => y.k === a.k && this.is((y as { d: Type }).d, (x as { d: Type }).d))) ?? ANY;
    }
    return a;
  }
  private child(cx: Cx, soft = false): Cx { return { ...cx, env: { v: new Map(), up: cx.env, soft } }; }

  private ev(e: Ex, cx: Cx, whole = false): Ty {
    void whole;
    switch (e.k) {
      case 'id': case 'mem': { const h = this.look(e, cx); this.refs(h, cx); return h.ty.k === 'ext' && h.ty.n?.startsWith('=') ? EXT : h.ty; }
      case 'call': return this.call(e, cx);
      case 'new': {
        const t = e.t ? this.type(e.t, cx) : ANY;
        for (const x of e.a) this.ev(x, cx);
        for (const x of e.i) this.ev(x, cx);
        if (e.t && t.k === 'inst') this.hit(cx, t.d.d.id, 'call', true, e.t.p, this.lang === 'csharp' && t.d.d.kind === 'class' ? (e.c ?? undefined) : undefined);
        return t;
      }
      case 'lit': return e.n ? { k: 'ext', n: e.n } : EXT;
      case 'at': {
        const o = this.ev(e.o, cx);
        for (const x of e.i) this.ev(x, cx);
        if (o.k === 'fn' || (o.k === 'cls' && this.lang !== 'csharp')) return o;
        const u = this.under(o);
        if (u.k === 'map') return u.of;
        if (u.k === 'tup') { return u.a[0] ?? ANY; }
        if (u.k === 'inst') {
          if (this.lang === 'python') { const g = this.find(u.d, '__getitem__')?.defs; return g ? this.ret(g[0]!, u) : ANY; }
          const ix = u.d.parts.flatMap((d) => d.loose).find((d) => d.n === 'this[]');
          if (ix) this.hit(cx, u.d.d.id, 'ref', !u.w, e.p ?? 0);
          return ix ? this.ret(ix, u) : this.each(u);
        }
        return u.k === 'list' ? u.of : u.k === 'any' ? u : this.lang === 'python' ? LOOSE : EXT;
      }
      case 'wait': { const o = this.ev(e.o, cx); return o.k === 'box' ? o.of : o; }
      case 'fn': return this.lambda(e, [], cx);
      case 'cast': { if (e.o) this.ev(e.o, cx); return this.type(e.t, cx); }
      case 'seq': for (const x of e.a) this.ev(x, cx); return EXT;
      case 'or': { if (e.x) this.ev(e.x, cx); const all = e.a.map((x) => this.ev(x, cx)); return this.join(all); }
      case 'list': return { k: 'list', of: this.join(e.a.map((x) => this.ev(x, cx))) };
      case 'map': { const k = e.a.map((x) => this.ev(x, cx)), v = e.v.map((x) => this.ev(x, cx)); return { k: 'map', key: k.find(known) ?? EXT, of: this.join(v) }; }
      case 'tup': return { k: 'tup', a: e.a.map((x) => this.ev(x, cx)) };
      case 'comp': { const c = this.child(cx); this.body(e.b, c); const v = this.ev(e.v, c); return e.w === 'one' ? v : e.w === 'map' ? { k: 'map', key: EXT, of: v } : { k: 'list', of: v }; }
      case 'let': { this.stmt(e.s, cx); return this.env(cx.env, e.s.n[0]!) ?? ANY; }
      case 'type': { const t = this.type(e.t, cx); return t.k === 'inst' ? { ...t, k: 'cls' } : t; }
      case 'this': return cx.td ? { k: 'inst', d: cx.td } : ANY;
      case 'super': {
        const b = cx.td ? this.bases(cx.td) : [], own = b.find((x) => x.k === 'inst' && x.d.d.kind === 'class');
        return own ?? (this.lang === 'python' ? LOOSE : EXT);
      }
    }
  }
  private lambda(e: Ex & { k: 'fn' }, want: Ty[], cx: Cx): Ty {
    const c = this.child(cx);
    const ps = e.ps.map((p, i) => { const t = p.t ? this.type(p.t, cx) : (want[i] ?? ANY); c.env.v.set(p.n, t); return t; });
    c.rets = [];
    delete c.ylds;
    this.body(e.b, c);
    return { k: 'lam', ps, r: c.rets.find(known) ?? c.rets[0] ?? EXT };
  }
  /** Tür değişkenlerini verilen değerlerden bulur. */
  private unify(t: T | undefined, v: Ty, names: Set<string>, out: Map<string, Ty>): void {
    if (!t) return;
    if (t.n.length === 1 && names.has(t.n[0]!)) { if (known(v) && !out.has(t.n[0]!)) out.set(t.n[0]!, v); return; }
    if (!t.a) return;
    if (t.n[0] === '*list') this.unify(t.a[0], this.each(v), names, out);
    else if (t.n[0] === '*map' && v.k === 'map') (this.unify(t.a[0], v.key, names, out), this.unify(t.a[1], v.of, names, out));
    else if (t.n[0] === '*fn' && v.k === 'lam') this.unify(t.a.at(-1), v.r, names, out);
    else if (v.k === 'inst' && v.a) t.a.forEach((x, i) => this.unify(x, v.a![i] ?? ANY, names, out));
    else if (v.k === 'box') this.unify(t.a[0], v.of, names, out);
  }
  private call(e: Ex & { k: 'call' }, cx: Cx): Ty {
    if (e.f.k === 'id' && e.f.n === '=') {
      const l = this.ev(e.a[0]!, cx), r = e.a[1]!;
      if (r.k === 'fn') this.lambda(r, l.k === 'lam' ? l.ps : [], cx);
      else if (r.k === 'new' && !r.t) { this.ev(r, cx); if (l.k === 'inst') this.hit(cx, l.d.d.id, 'call', true, r.p, r.c ?? undefined); }
      else {
        const v = this.ev(r, cx), a = e.a[0]!;
        // (var a, var b) = Bul();
        if (a.k === 'tup') a.a.forEach((x, i) => { if (x.k === 'let' && !x.s.t) this.put(cx.env, x.s.n[0]!, this.part(v, i)); });
        else if (a.k === 'let' && a.s.how === 'tuple') a.s.n.forEach((n, i) => this.put(cx.env, n, this.part(v, i)));
        return l;
      }
      return l;
    }
    const h = this.look(e.f, cx), args: (Ty | null)[] = e.a.map((x) => (x.k === 'fn' || (x.k === 'let' && x.out && !x.s.t) || (x.k === 'new' && !x.t) ? null : this.ev(x, cx)));
    const late = (want: (i: number) => Ty[], outs: (i: number) => Ty = () => ANY): void =>
      e.a.forEach((x, i) => {
        if (args[i]) return;
        if (x.k === 'fn') args[i] = this.lambda(x, want(i), cx);
        else if (x.k === 'let') { for (const n of x.s.n) this.put(cx.env, n, outs(i)); args[i] = outs(i); }
        else { this.ev(x, cx); const t = outs(i); if (t.k === 'inst') this.hit(cx, t.d.d.id, 'call', true, x.k === 'new' ? x.p : 0); args[i] = t; }
      });
    const ty = h.ty;
    switch (ty.k) {
      case 'fn': {
        const fs = ty.many ? ty.fs : this.pick(ty.fs, e.c, args, ty);
        const d = fs[0] ?? ty.fs[0]!, skip = d.ext && ty.on?.k === 'ext' && ty.on.n === '*' ? 1 : 0;
        const names = new Set((d.recv ? [] : (d.gens ?? [])).map((g) => g.n)), bound = new Map<string, Ty>();
        if (ty.a) (d.gens ?? []).forEach((g, i) => ty.a![i] && bound.set(g.n, ty.a![i]!));
        if (skip && e.f.k === 'mem') this.unify(d.ps[0]!.t, this.ev(e.f.o, { ...cx, rec: null }), names, bound);
        args.forEach((a, i) => a && this.unify(this.param(d, i + skip)?.t, a, names, bound));
        const at = (i: number): Ty => {
          const t = this.param(d, i + skip)?.t;
          if (!t) return ANY;
          const c = this.quiet(d, d.own);
          if (ty.on) this.bindGens(ty.on, c, ty.on.k === 'inst' ? ty.on.d : undefined);
          for (const g of names) c.gens.set(g, bound.get(g) ?? ANY);
          return this.type(t, c);
        };
        late((i) => { const t = this.under(at(i)); return t.k === 'lam' ? t.ps : t.k === 'box' && t.of.k === 'lam' ? t.of.ps : []; }, at);
        args.forEach((a, i) => a && this.unify(this.param(d, i + skip)?.t, a, names, bound));
        for (const f of fs.slice(0, 5)) this.hit(cx, f.id, 'call', !ty.w && fs.length === 1, h.p || e.p, e.c === null ? undefined : e.c, ty.many ? 'dynamic-key' : undefined);
        const r = this.ret(d, ty.on, bound);
        return ty.w || fs.length > 1 ? weak(r) : r;
      }
      case 'cls':
        late(() => []);
        for (const t of h.to) this.hit(cx, t.id, this.lang === 'python' ? 'call' : 'ref', !ty.w && !t.w, h.p, this.lang === 'python' ? (e.c ?? undefined) : undefined);
        // Değerleri kendisi alan kurucu yoksa sınıfın değer sayısı bilinmez.
        return { k: 'inst', d: ty.d, w: ty.w, a: ty.a };
      case 'inst': case 'lam': {
        this.refs(h, cx);
        const u = this.under(ty);
        late((i) => (u.k === 'lam' && u.ps[i]?.k === 'lam' ? (u.ps[i] as { ps: Ty[] }).ps : []));
        if (u.k === 'lam') return u.r;
        const c = ty.k === 'inst' && this.lang === 'python' ? this.find(ty.d, '__call__')?.defs : undefined;
        if (c) return this.hit(cx, c[0]!.id, 'call', !(ty as { w?: boolean }).w, h.p, e.c ?? undefined), this.ret(c[0]!, ty);
        return ANY;
      }
      case 'bi': {
        this.refs(h, cx);
        const elem = ty.on.k === 'tup' ? ANY : ty.on.k === 'map' && this.lang === 'csharp' && !/^(?:GetOrAdd|AddOrUpdate|TryGetValue)$/.test(ty.n) ? this.each(ty.on) : ty.on.k === 'map' || ty.on.k === 'list' ? ty.on.of : ANY;
        const same = args.find((a) => a && known(a) && a.k === elem.k);
        late(() => (ty.n === 'Aggregate' ? [ANY, elem] : [elem, same ?? EXT]), () => (ty.on.k === 'map' ? ty.on.of : elem));
        return this.builtin(ty.on, ty.n, args as Ty[], e.a);
      }
      case 'any': {
        this.refs(h, cx);
        late(() => []);
        const n = e.f.k === 'mem' ? e.f.n : '';
        const all = n && !COMMON.has(n) && !/^__/.test(n) ? (this.methods.get(n) ?? []).filter((d) => !(d.own?.kind === 'interface' && this.lang === 'go') || true) : [];
        const few = all.length > 0 && all.length <= 3;
        if (cx.rec && (all.length || !ty.x) && this.once2(cx, e.p)) cx.rec.missing++;
        if (!few) return ty;
        for (const d of all) this.hit(cx, d.id, 'call', false, h.p, undefined, 'name');
        return all.length === 1 ? weak(this.ret(all[0]!)) : ANY;
      }
      default: {
        this.refs(h, cx);
        late(() => []);
        return this.lang === 'python' ? this.python(ty, args as Ty[]) : EXT;
      }
    }
  }
  private once2(cx: Cx, p: number): boolean { const k = `${cx.from}:${p}`; return cx.rec!.seen.has(k) ? false : (cx.rec!.seen.add(k), true); }
  /** Python'un kendi işlevleri. */
  private python(f: Ty, a: Ty[]): Ty {
    const n = f.k === 'ext' ? f.n?.slice(1) : undefined, el = (): Ty => (a[0] ? this.each(a[0]) : ANY);
    switch (n) {
      case 'enumerate': return { k: 'list', of: { k: 'tup', a: [EXT, el()] } };
      case 'sorted': case 'list': case 'set': case 'tuple': case 'reversed': case 'iter': case 'frozenset': return { k: 'list', of: el() };
      case 'filter': return { k: 'list', of: a[1] ? this.each(a[1]) : ANY };
      case 'next': case 'max': case 'min': return a.length > 1 && n !== 'next' && !(a[0]!.k === 'list') ? (a.find(known) ?? ANY) : el();
      case 'zip': return { k: 'list', of: { k: 'tup', a: a.map((x) => this.each(x)) } };
      case 'map': { const r = a[0]; return { k: 'list', of: r?.k === 'fn' ? this.ret(r.fs[0]!, r.on) : r?.k === 'lam' ? r.r : r?.k === 'cls' ? { ...r, k: 'inst' } : ANY }; }
      case 'type': return a[0]?.k === 'inst' ? { ...a[0], k: 'cls' } : LOOSE;
      case 'dict': return { k: 'map', key: EXT, of: ANY };
      case 'getattr': return ANY;
      case 'str': case 'len': case 'int': case 'float': case 'bool': case 'repr': case 'input': case 'print': case 'open': case 'range': case 'isinstance': case 'hasattr': case 'sum': case 'abs': case 'round': case 'any': case 'all': case 'id': case 'hash': case 'ord': case 'chr': case 'bytes': return { k: 'ext', n };
      default: return LOOSE;
    }
  }
  private builtin(on: Ty, n: string, a: Ty[], ex: Ex[]): Ty {
    void ex;
    // Hizmet<T>(), Cast<T>() : dönüşün T olduğu ada bakılarak varsayılır.
    if (on.k === 'tup') { const t = weak(on.a.at(-1) ?? EXT); return /^(?:Cast|OfType|GetServices|GetComponents|Set|Query\w*)$/.test(n) ? { k: 'list', of: t } : on.a.length === 1 ? (/Async$/.test(n) ? { k: 'box', of: t, n: 'Task' } : t) : EXT; }
    if (on.k !== 'list' && on.k !== 'map') return EXT;
    const el = on.k === 'map' && this.lang === 'csharp' ? this.each(on) : on.of, lam = a.find((x) => x?.k === 'lam' || x?.k === 'fn');
    const made = lam?.k === 'lam' ? lam.r : lam?.k === 'fn' ? this.ret(lam.fs[0]!) : ANY;
    if (on.k === 'map') {
      if (/^(?:get|pop|setdefault|GetValueOrDefault|GetOrAdd|AddOrUpdate)$/.test(n)) return on.of;
      if (n === 'values') return { k: 'list', of: on.of };
      if (n === 'keys') return { k: 'list', of: on.key };
      if (n === 'items') return { k: 'list', of: { k: 'tup', a: [on.key, on.of] } };
      if (n === 'copy') return on;
    }
    if (SAME.test(n)) return { k: 'list', of: el };
    if (n === 'Select' || n === 'ConvertAll') return { k: 'list', of: made };
    if (n === 'SelectMany') return { k: 'list', of: this.each(made) };
    if (n === 'GroupBy' || n === 'Chunk') return { k: 'list', of: { k: 'list', of: el } };
    if (n === 'ToDictionary' || n === 'ToLookup') { const v = a[1]; return { k: 'map', key: made, of: v?.k === 'lam' ? v.r : n === 'ToLookup' ? { k: 'list', of: el } : el }; }
    if (n === 'Zip') return { k: 'list', of: { k: 'tup', a: [el, a[0] ? this.each(a[0]) : ANY] } };
    if (ONE.test(n)) return el;
    return EXT;
  }
  private param(d: Def, i: number): Def['ps'][number] | undefined {
    const p = d.ps[i] ?? (d.ps.at(-1)?.rest ? d.ps.at(-1) : undefined);
    return p;
  }
  /** Aynı adlı yöntemlerden, verilen değerlerin sayısına ve bilinen türlerine uyanlar. */
  private pick(fs: Def[], c: number | null, args: (Ty | null)[], fn: Ty & { k: 'fn' }): Def[] {
    if (fs.length < 2) return fs;
    const skip = (d: Def): number => (d.ext && fn.on?.k === 'ext' ? 1 : 0);
    let left = c === null ? fs : fs.filter((d) => { const ps = d.ps.slice(skip(d)); return c >= ps.filter((p) => !p.opt && !p.rest).length && (ps.some((p) => p.rest) || c <= ps.length); });
    if (!left.length) left = fs;
    if (left.length > 1 && fn.a) { const g = left.filter((d) => d.gens?.length === fn.a!.length); if (g.length) left = g; }
    const score = (d: Def): number => args.reduce((s, a, i) => {
      const t = this.param(d, i + skip(d))?.t;
      if (!a || !t || !known(a) && !(a.k === 'ext' && a.n)) return s;
      if (d.gens?.some((g) => g.n === t.n[0])) return s;
      const w = this.type(t, this.quiet(d, d.own));
      if (a.k === 'inst') return w.k === 'inst' ? s + (this.is(a.d, w.d) ? (a.d === w.d ? 3 : 2) : -9) : s + (w.k === 'ext' && w.n === 'object' ? 0 : w.k === 'ext' && !this.open(a.d) ? -9 : 0);
      if (a.k === 'ext') return w.k === 'inst' || w.k === 'list' || w.k === 'map' || w.k === 'lam' ? s - (PLAIN.test(a.n!) ? 9 : 0) : w.k === 'ext' ? s + (w.n === a.n ? 3 : PLAIN.test(a.n!) && w.n && PLAIN.test(w.n) && (a.n !== 'int' || !NUMBER.test(w.n)) ? -9 : 0) : s;
      return s + (w.k === a.k ? 2 : w.k === 'inst' || (w.k === 'ext' && w.n && PLAIN.test(w.n)) ? -9 : 0);
    }, 0);
    if (left.length > 1) { const all = left.map((d) => [score(d), d] as const), top = Math.max(...all.map((x) => x[0])); left = all.filter((x) => x[0] === top).map((x) => x[1]); }
    // Değer sayısı birebir tutan, isteğe bağlı değerlisinden önce gelir.
    if (left.length > 1 && c !== null) { const exact = left.filter((d) => d.ps.length - skip(d) === c && !d.ps.some((p) => p.rest)); if (exact.length) left = exact; }
    return left;
  }

  // ---- Deyimler ----

  private put(e: Env, n: string, t: Ty): void {
    if (n === '_') return;
    while (e.soft && e.up) (e.v.set(n, t), (e = e.up));
    e.v.set(n, t);
  }
  private body(b: St[], cx: Cx): void {
    // C#: iç işlevler tanımlandıkları satırdan önce de çağrılabilir.
    if (this.lang === 'csharp') for (const s of b) if (s.k === 'def') this.put(cx.env, s.d.n, { k: 'fn', fs: [s.d] });
    for (const s of b) this.stmt(s, cx);
  }
  private stmt(s: St, cx: Cx): void {
    switch (s.k) {
      case 'ex': this.ev(s.e, cx); break;
      case 'ret': { const t = this.ev(s.e, cx); cx.rets?.push(t); break; }
      case 'yield': { const t = this.ev(s.e, cx); cx.ylds?.push(t); break; }
      case 'blk': this.body(s.b, this.child(cx, this.lang === 'python')); break;
      case 'let': {
        const t = s.t && this.type(s.t, cx);
        const v = s.v ? (s.v.k === 'fn' && t?.k === 'lam' ? this.lambda(s.v, t.ps, cx) : this.ev(s.v, cx)) : undefined;
        if (s.how === 'each') { const e = t ?? this.each(v ?? ANY); s.n.length > 1 ? s.n.forEach((n, i) => this.put(cx.env, n, this.part(e, i))) : this.put(cx.env, s.n[0]!, e); break; }
        if (s.how === 'range') { const u = this.under(v ?? ANY); this.put(cx.env, s.n[0]!, u.k === 'map' ? u.key : u.k === 'list' && s.n.length === 1 && s.v?.k !== 'lit' ? { k: 'ext', n: 'int' } : EXT); if (s.n[1]) this.put(cx.env, s.n[1], u.k === 'map' || u.k === 'list' ? u.of : u.k === 'any' ? ANY : EXT); break; }
        if (s.how === 'tuple' && s.n.length > 1) { s.n.forEach((n, i) => this.put(cx.env, n, t ?? this.part(v ?? ANY, i))); break; }
        // Python: x = None, bilinen türü silmez.
        if (this.lang === 'python' && !t && s.v?.k === 'lit' && !s.v.n && this.env(cx.env, s.n[0]!)) break;
        const e = t && (known(t) || !v) ? t : (v ?? ANY);
        if (this.lang === 'python' && t && !v && cx.env.soft) cx.env.v.set(s.n[0]!, e);
        else this.put(cx.env, s.n[0]!, e);
        break;
      }
      case 'setf': {
        const t = s.t && this.type(s.t, cx), v = s.v ? this.ev(s.v, cx) : undefined, r = t && known(t) ? t : (v ?? ANY);
        if (cx.setf && (!cx.setf.has(s.n) || (!known(cx.setf.get(s.n)!) && known(r)))) cx.setf.set(s.n, r);
        break;
      }
      case 'glob': for (const n of s.n) { let e: Env = cx.env; while (e.soft && e.up) e = e.up; (e.glob ??= new Set()).add(n); } break;
      case 'use': {
        if (cx.rec) this.imports(cx.u, s.u, cx.rec);
        if (s.u.star) break;
        const h = this.use(cx.u.file, s.u, s.u.p);
        this.put(cx.env, this.bound(s.u), h.ty);
        break;
      }
      case 'def': {
        this.put(cx.env, s.d.n, { k: 'fn', fs: [s.d] });
        const c = { ...cx, from: s.d.id };
        delete c.rets; delete c.ylds;
        if (cx.rec) this.run(s.d, c);
        break;
      }
    }
  }
  /** Bir işlevin gövdesini baştan sona izler. */
  private run(d: Def, cx: Cx): void {
    const c: Cx = { ...cx, env: { v: new Map(), up: cx.env }, gens: new Map(cx.gens) };
    if (d.recv) for (const g of d.gens ?? []) c.gens.set(g.n, ANY);
    else for (const g of d.gens ?? []) c.gens.set(g.n, g.t ? this.type(g.t, c) : ANY);
    for (const x of d.pre) this.ev(x, cx);
    if (d.recv) { const t = this.findType({ n: [d.recv], p: 0 }, cx); if (t) { this.hit(c, t.d.id, 'type', true, d.b.length ? -1 : -1); if (d.self) c.env.v.set(d.self, { k: 'inst', d: t }); } }
    else if (d.self && c.td) c.env.v.set(d.self, { k: d.st ? 'cls' : 'inst', d: c.td });
    for (const p of d.ps) { const t = p.t ? this.type(p.t, c) : ANY; c.env.v.set(p.n, p.rest && t.k !== 'list' && t.k !== 'map' ? { k: 'list', of: t } : t); }
    if (d.r) this.type(d.r, c);
    if (d.own && this.lang === 'csharp') c.env.v.set('value', d.r ? this.type(d.r, { ...c, rec: null }) : EXT);
    this.body(d.b, c);
  }

  // ---- Bağlantılar ----

  private hit(cx: Cx, to: string, kind: EdgeKind, certain: boolean, p: number, args?: number, reason: Reason = certain ? 'resolved' : 'name'): void {
    const r = cx.rec;
    if (!r || cx.from === to) return;
    for (let x: string | null | undefined = cx.from; x; x = r.parent.get(x)) if (x === to) return;
    const line = p < 0 ? (cx.u.symbols.find((s) => s.id === cx.from)?.line ?? 1) : cx.u.lineAt(p);
    this.edge(r, cx.from, to, kind, certain, reason, line, args);
    if (this.lang === 'go') {
      const a = cx.u.file, b = to.slice(0, to.indexOf('#'));
      if (path.posix.dirname(a) !== path.posix.dirname(b)) { const u = cx.u.uses.find((x) => this.goDir(x.path) === path.posix.dirname(b)); if (u && !r.edges.has(`${a}\n${b}`)) this.edge(r, a, b, 'import', true, 'resolved', cx.u.lineAt(u.p)); }
    }
  }
  private edge(r: Rec, from: string, to: string, kind: EdgeKind, certain: boolean, reason: Reason, line: number, args?: number): void {
    const key = `${from}\n${to}`, old = r.edges.get(key);
    let e = old;
    if (!old) r.edges.set(key, (e = { from, to, kind, certain, reason, line, count: 1 }));
    else if (certain && !old.certain) r.edges.set(key, (e = { from, to, kind, certain, reason, line, count: old.count + 1 }));
    else {
      old.count++;
      if (certain === old.certain && (old.kind === 'type' || (old.kind === 'ref' && kind === 'call')) && kind !== 'type') old.kind = kind;
    }
    if (args !== undefined && certain) (e!.calls ??= []).push([line, args]);
  }
  private imports(u: Unit, x: Use, r: Rec): void {
    const m = this.module(u.file, x.path);
    if (m === null) return;
    const line = u.lineAt(x.p), sub = x.name && this.moduleFile(m ? `${m}/${x.name}` : x.name), f = this.moduleFile(m);
    const own = f && x.name ? this.inModule(m, x.name, 0) : null;
    if (sub && (!own || own.ty.k === 'mod')) { if (sub !== u.file) this.edge(r, u.file, sub, 'import', true, 'resolved', line); }
    else if (f && f !== u.file) {
      this.edge(r, u.file, f, 'import', true, 'resolved', line);
      if (/__init__\.py$/.test(u.file)) r.edges.get(`${u.file}\n${f}`)!.reexport = true;
    }
  }

  link(file: string): FileResult {
    this.index();
    const u = this.units.get(file)!;
    const rec: Rec = { edges: new Map(), parent: new Map(u.symbols.map((s) => [s.id, s.parent])), missing: 0, seen: new Set() };
    const at = (from: string, td?: Type): Cx => ({ u, from, td, env: { v: new Map(), up: null }, gens: this.gensOf(td), rec });
    if (this.lang === 'python') for (const x of u.uses) this.imports(u, x, rec);
    if (this.lang === 'go') for (const x of u.uses) if (x.as === '_') { const d = this.goDir(x.path); for (const f of d !== null ? (this.spaces.get(d)?.files ?? []) : []) if (!/_test\.go$/.test(f)) this.edge(rec, file, f, 'import', true, 'resolved', u.lineAt(x.p)); }
    const file0 = at(file);
    for (const v of u.vals) { const cx = at(v.id); if (v.t) this.type(v.t, cx); if (v.v && (v.how === 'is' || v.i === 0)) this.ev(v.v, cx); }
    for (const d of u.types) {
      const t = this.typeOf.get(d)!, cx = at(d.id, t);
      for (const x of d.pre) this.ev(x, cx);
      for (const g of d.gens) if (g.t) cx.gens.set(g.n, this.type(g.t, cx));
      for (const b of d.bases) {
        const r = this.type(b, cx);
        if (r.k === 'inst') { const e = rec.edges.get(`${d.id}\n${r.d.d.id}`); if (e) e.kind = 'extends'; }
      }
      if (this.lang === 'go') for (const f of d.fields) if (f.t) this.type(f.t, cx);
      if (d.t) this.type(d.t, cx);
      this.body(d.body, this.child(cx));
      for (const x of d.loose) this.run(x, at(d.id, t));
      for (const x of d.defs) this.run(x, at(x.id, t));
      this.dispatch(t, d, rec, u);
    }
    for (const d of u.defs) this.run(d, at(d.id, d.recv ? undefined : undefined));
    this.body(u.body, file0);
    return { file: { path: file, lines: u.lines, analyzed: true, unresolved: rec.missing }, symbols: u.symbols, edges: [...rec.edges.values()], bodyHash: u.bodyHash, props: [] };
  }
  /** Üst türün yöntemi → onu uygulayan yöntem. Go'da türün arayüzü karşıladığı yöntemlerine bakılarak bulunur. */
  private dispatch(t: Type, d: TypeD, rec: Rec, u: Unit): void {
    const pair = (base: Def, own: Def): void => {
      const s = u.symbols.find((x) => x.id === own.id), line = s?.line ?? u.lineAt(d.p);
      if (base.id !== own.id) rec.edges.set(`${base.id}\n${own.id}`, { from: base.id, to: own.id, kind: 'dispatch', certain: false, reason: 'dispatch', line, at: own.file, count: 1 });
    };
    if (this.lang === 'go') {
      if (d.kind === 'interface') return;
      for (const i of this.ifaces) {
        const need = this.line(i).flatMap((x) => [...x.defs.values()].flat());
        const got = need.map((m) => { const f = this.find(t, m.n)?.defs?.[0]; return f && this.sameShape(m, f) ? f : null; });
        if (!need.length || got.some((x) => !x) || this.open(i)) continue;
        if (!rec.edges.has(`${d.id}\n${i.d.id}`)) this.edge(rec, d.id, i.d.id, 'extends', true, 'resolved', u.lineAt(d.p));
        else rec.edges.get(`${d.id}\n${i.d.id}`)!.kind = 'extends';
        need.forEach((m, k) => pair(m, got[k]!));
      }
      return;
    }
    const ups = this.line(t).slice(1);
    for (const x of d.defs) {
      if (x.n === '__init__' || (x.st && this.lang === 'csharp')) continue;
      for (const b of ups) {
        const m = b.defs.get(x.n)?.filter((y) => this.lang === 'python' || (y.ps.length === x.ps.length && !!y.prop === !!x.prop));
        if (!m?.length) continue;
        if (this.lang === 'csharp' && b.d.kind !== 'interface' && !x.over) continue;
        const best = m.find((y) => y.ps.every((q, i) => q.t?.n.at(-1) === x.ps[i]?.t?.n.at(-1))) ?? (m.length === 1 ? m[0] : undefined);
        if (best) pair(best, x);
        if (b.d.kind !== 'interface') break;
      }
    }
  }
  private sameShape(a: Def, b: Def): boolean {
    const s = (t: T | undefined): string => (!t ? '' : `${t.n.at(-1)}<${(t.a ?? []).map(s).join()}>`);
    const gen = new Set(b.gens?.map((g) => g.n)), loose = (x: string, y: string): boolean => x === y || [...gen].some((g) => x.includes(g) || y.includes(g)) || !!a.own?.gens.length;
    return a.ps.length === b.ps.length && a.ps.every((p, i) => loose(s(p.t), s(b.ps[i]!.t))) && loose(s(a.r), s(b.r));
  }
}
const LISTOWN = /^(?:IndexOf|LastIndexOf|Contains|Add|AddRange|Insert|InsertRange|Remove|RemoveAt|RemoveAll|RemoveRange|Clear|Sort|Reverse|ForEach|Find|FindIndex|FindAll|Exists|BinarySearch|CopyTo|TrueForAll|Push|Enqueue)$/;
const PLAIN = /^(?:string|int|long|short|byte|bool|double|float|decimal|char|object|uint|ulong|ushort|sbyte|nint|nuint|str)$/;
const NUMBER = /^(?:long|short|byte|double|float|decimal|uint|ulong|ushort|sbyte|nint|nuint)$/;
