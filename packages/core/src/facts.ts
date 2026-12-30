import type { Ast, AstNode, Kinds } from './compiler.ts';
import type { Outline } from './extract.ts';
import { HOLE, looksSql, parseSql, type SqlUse } from './sql.ts';

/** Adresin bir parçası: düz metin, onu saran fonksiyonun parametresi ya da çalışırken belli olan bölüm (null). */
export type Part = string | { p: number; k?: string; d?: string } | null;
/** Sembole götüren kullanım: [sembol, kesin mi]. */
export type Link = [id: string, certain: boolean];

export interface Arg {
  /** Metin değeri */
  s?: Part[];
  /** `{ method: … }` seçenekleri; birden çoksa koşula göre değişir. */
  m?: Part[];
  /** Yerinde yazılmış fonksiyon: blocks içindeki sırası */
  f?: number;
  /** Adıyla verilen fonksiyonlar */
  to?: Link[];
  /** Saran fonksiyonun kendi parametresi aynen veriliyor. */
  p?: number;
  /** Öğe veriliyorsa okunur adı: #giris-formu */
  n?: string;
  /** HTML'deki onclick="ad()" gibi, yalnızca adı bilinen fonksiyonlar */
  names?: string[];
}
/** Kendi kutusu olmayan, yerinde yazılmış fonksiyon. */
export interface Block {
  from: string;
  line: number;
  /** Saran blok; yoksa -1 */
  in: number;
  to: Link[];
  /** İçinde çağrılan, saran fonksiyona ait parametreler */
  p: number[];
}
export interface Call {
  from: string;
  line: number;
  in: number;
  to: Link[];
  /** Repo dışındaki istek işlevi: fetch, axios… */
  net?: string;
  args: Arg[];
}
export interface Listener {
  from: string;
  line: number;
  in: number;
  event: string;
  /** Düğmenin yazısı, seçicisi ya da değişken adı */
  label: string;
  /** Öğe, saran fonksiyona parametreyle geliyorsa sırası; yazısı çağrıldığı yerden okunur. */
  lp?: number;
  h: Arg;
}
export interface Step extends Arg {
  text: string;
  /** require('./x') ile verilen dosya */
  file?: string;
}
export interface RouteFact {
  router: string;
  /** Yönlendirici bulunduysa kesin; yalnızca adına bakılarak anlaşıldıysa olası. */
  certain: boolean;
  /** get, post…; 'use' ara katman ya da alt yönlendirici, 'all' her yöntem */
  method: string;
  /** null: adres çalışırken belli oluyor */
  paths: (string | null)[];
  steps: Step[];
  from: string;
  line: number;
  pos: number;
}
export interface SqlFact extends SqlUse {
  from: string;
  line: number;
  in: number;
  /** Sorgunun döngü içinde çalıştığı satır */
  loop?: number;
}
/** HTML öğesi: listelerde düğmenin yazısını göstermek için. */
export interface Dom {
  id: string;
  tag: string;
  text: string;
  line: number;
}
export interface Facts {
  blocks: Block[];
  calls: Call[];
  listeners: Listener[];
  routers: { id: string; app: boolean; line: number }[];
  routes: RouteFact[];
  sql: SqlFact[];
  env: { name: string; from: string; line: number }[];
  /** Döngü içinden çağrılanlar */
  loops: { from: string; line: number; to: Link[] }[];
  /** İsteği 401 (giriş gerekli) ve 403 (yetki yok) ile geri çevirebilen kodlar */
  denies: [id: string, status: 401 | 403][];
  /** Yalnızca yerinde yazılmış fonksiyonların içinden kullanılanlar: "from\nto" */
  inner: string[];
  /** Repodaki bir fonksiyona değer olarak verilenler; orada olaya bağlanıyorsa çağrı sayılmaz. */
  handed: { edge: string; to: string; arg: number }[];
  dom?: Dom[];
}

const WORTH = /\bfetch\b|axios|addEventListener|\bon[A-Za-z]+["']?\s*[=:]|["'`]\/|\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE|select|insert|update|delete)\b|process\.env|import\.meta\.env|express|Router/;
const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all', 'use']);
const NET = /^(?:fetch|axios|ky|got|\$|jQuery|superagent|XMLHttpRequest)$/;
const EACH = new Set(['map', 'forEach', 'filter', 'some', 'every', 'find', 'findIndex', 'findLast', 'flatMap', 'reduce', 'reduceRight', 'sort']);
const QUERY = /^(?:prepare|query|exec|execute|run|all|get|each|iterate|raw|sql|unsafe|\$queryRaw\w*|\$executeRaw\w*)$/;
const RUN = /^(?:run|get|all|iterate|execute|exec|query|each|values)$/;

/** Bir düğümün adres ya da SQL metni dışındaki kaynağını kısaltır. */
const brief = (s: string): string => { const x = s.replace(/\s+/g, ' ').trim(); return x.length > 60 ? x.slice(0, 57) + '…' : x; };

/**
 * İstek, rota, olay ve SQL bulguları. Adların neye karşılık geldiği derleyicinin verdiği yanıttan (answer) okunur;
 * burada ayrıca soru sorulmaz.
 */
export function facts(o: Outline, { root, text }: Ast, K: Kinds, answer: (n: AstNode) => Link[], fileAt: (n: AstNode) => string | null, isFunctionId: (id: string) => boolean, edges: { from: string; to: string }[]): Facts | null {
  if (!WORTH.test(text)) return null;
  const out: Facts = { blocks: [], calls: [], listeners: [], routers: [], routes: [], sql: [], env: [], loops: [], denies: [], inner: [], handed: [] };
  const line = (n: AstNode): number => o.lineAt(n.getStart(root));
  const src = (n: AstNode): string => text.slice(n.getStart(root), n.end);
  const isFn = (n: AstNode | undefined): boolean => !!n && (n.kind === K.ArrowFunction || n.kind === K.FunctionExpression);
  const fnLike = (n: AstNode): boolean => isFn(n) || n.kind === K.FunctionDeclaration || n.kind === K.MethodDeclaration || n.kind === K.Constructor || n.kind === K.GetAccessor || n.kind === K.SetAccessor;
  const bare = (n: AstNode | undefined): AstNode | undefined => {
    while (n && (n.kind === K.ParenthesizedExpression || n.kind === K.AsExpression || n.kind === K.SatisfiesExpression || n.kind === K.NonNullExpression || n.kind === K.AwaitExpression)) n = n.expression as AstNode;
    return n;
  };
  const textOf = (n: AstNode | undefined): string | null => (n && (n.kind === K.StringLiteral || n.kind === K.NoSubstitutionTemplateLiteral) ? String(n.text) : null);
  const propName = (n: AstNode | undefined): string => (n && (n.kind === K.Identifier || n.kind === K.StringLiteral) ? String(n.text) : '');

  // Sembol aralıkları: en dar olan sahibidir.
  const spans = o.symbols.flatMap((s) => s.ranges.map((r) => ({ id: s.id, ...r }))).sort((a, b) => a.start - b.start || b.end - a.end);
  const ownerAt = (pos: number): string => {
    let best = o.file, size = Infinity;
    for (const r of spans) {
      if (r.start > pos) break;
      if (r.end > pos && r.end - r.start < size) (best = r.id), (size = r.end - r.start);
    }
    return best;
  };
  /** Fonksiyon düğümünün kendi kutusu var mı? `const ad = () => …` da kendi kutusudur. */
  const ownBox = (n: AstNode): string | null => {
    const id = o.byRange.get(`${n.pos}:${n.end}`) ?? null;
    if (id || isFn(n)) return id;
    return null;
  };

  /** Bir adın bu dosyadaki değeri (yalnızca const). */
  const consts = new Map<string, { init: AstNode; start: number; end: number }[]>();
  const constOf = (name: string, at: number): AstNode | null => {
    let best = null as { init: AstNode; start: number; end: number } | null;
    for (const c of consts.get(name) ?? []) if (c.start <= at && c.end >= at && (!best || c.end - c.start < best.end - best.start)) best = c;
    return best?.init ?? null;
  };
  /** Ad, onu saran bir fonksiyonun parametresi mi? Sembolün kendi fonksiyonununki değilse değeri bilinmez. */
  const paramOf = (n: AstNode): Exclude<Part, string> | undefined => {
    const name = String(n.text);
    for (let f: AstNode | undefined = n.parent; f; f = f.parent) {
      if (!fnLike(f)) continue;
      const list = (f.parameters ?? []) as AstNode[];
      for (let i = 0; i < list.length; i++) {
        const p = list[i]!;
        const mine = f.kind === K.FunctionDeclaration || f.kind === K.MethodDeclaration || !!ownBox(f);
        if (p.name.kind === K.Identifier) { if (p.name.text === name) return mine && !p.dotDotDotToken ? { p: i } : null; }
        else for (const e of (p.name.elements ?? []) as AstNode[]) if (e.name?.kind === K.Identifier && e.name.text === name)
          return mine && p.name.kind === K.ObjectBindingPattern ? { p: i, k: propName(e.propertyName ?? e.name), ...(textOf(bare(e.initializer)) !== null ? { d: textOf(bare(e.initializer))! } : {}) } : null;
      }
    }
    return undefined;
  };

  /** Metnin bilinen parçaları; hiçbir şey bilinmiyorsa [null]. */
  const parts = (raw: AstNode | undefined, depth = 0): Part[] => {
    const n = bare(raw);
    if (!n || depth > 6) return [null];
    const t = textOf(n);
    if (t !== null) return [t];
    if (n.kind === K.TemplateExpression) {
      const list: Part[] = [String(n.head.text)];
      for (const s of n.templateSpans as AstNode[]) list.push(...parts(s.expression, depth + 1), String(s.literal.text));
      return merge(list);
    }
    if (n.kind === K.BinaryExpression && n.operatorToken.kind === K.PlusToken) return merge([...parts(n.left, depth + 1), ...parts(n.right, depth + 1)]);
    if (n.kind === K.ConditionalExpression) {
      const a = parts(n.whenTrue, depth + 1), b = parts(n.whenFalse, depth + 1);
      // `before ? `?before=…` : ''` adresi değiştirmez.
      const query = (x: Part[]): boolean => !x.length || (typeof x[0] === 'string' && (x[0] === '' || /^[?#&]/.test(x[0])));
      if (query(a) && query(b)) return typeof a[0] === 'string' && a[0] ? a : b;
      return JSON.stringify(a) === JSON.stringify(b) ? a : [null];
    }
    if (n.kind === K.Identifier) {
      const p = paramOf(n);
      if (p !== undefined) return [p];
      const c = constOf(String(n.text), n.pos);
      return c ? parts(c, depth + 1) : [null];
    }
    if (n.kind === K.CallExpression && n.expression.kind === K.PropertyAccessExpression && n.expression.name.text === 'join' && n.expression.expression.kind === K.ArrayLiteralExpression) {
      const sep = textOf(bare(n.arguments[0]));
      if (sep !== null) return merge((n.expression.expression.elements as AstNode[]).flatMap((e, i) => [...(i ? [sep] : []), ...parts(e, depth + 1)]));
    }
    return [null];
  };
  const merge = (list: Part[]): Part[] => {
    const r: Part[] = [];
    for (const p of list) {
      if (p === '') continue;
      const last = r.at(-1);
      if (typeof p === 'string' && typeof last === 'string') r[r.length - 1] = last + p;
      else if (!(p === null && last === null)) r.push(p);
    }
    return r.length ? r : [''];
  };
  const options = (raw: AstNode | undefined): Part[] => {
    const n = bare(raw);
    if (n?.kind === K.ConditionalExpression) return [...options(n.whenTrue), ...options(n.whenFalse)];
    const v = parts(n);
    return v.length === 1 ? [v[0]!] : [null];
  };
  /** `{ method: … }` içindeki yöntem; nesne değilse undefined */
  const methodOf = (raw: AstNode | undefined): Part[] | undefined => {
    let n = bare(raw);
    if (n?.kind === K.Identifier) {
      const p = paramOf(n);
      if (p) return p.k ? undefined : [{ p: p.p, k: 'method', d: 'GET' }];
      n = bare(constOf(String(n.text), n.pos) ?? undefined);
    }
    if (n?.kind !== K.ObjectLiteralExpression) return undefined;
    let r: Part[] = ['GET'];
    for (const p of n.properties as AstNode[]) {
      if (p.kind === K.SpreadAssignment) r = methodOf(p.expression) ?? r;
      else if (propName(p.name) === 'method') r = options(p.kind === K.ShorthandPropertyAssignment ? p.name : p.initializer);
    }
    return r;
  };

  const blockAt = new Map<AstNode, number>();
  const linksIn = (n: AstNode): Link[] => {
    const list: Link[] = [];
    const go = (x: AstNode): void => {
      if (x.kind === K.Identifier) for (const l of answer(x)) if (isFunctionId(l[0]) && !list.some((y) => y[0] === l[0])) list.push(l);
      x.forEachChild((c) => (go(c), undefined));
    };
    go(n);
    return list;
  };
  const handle = (raw: AstNode | undefined, here: number): Arg => {
    const n = bare(raw);
    if (n?.kind === K.Identifier) handler.add(n);
    return arg(raw, here);
  };
  const arg = (raw: AstNode | undefined, here: number): Arg => {
    const n = bare(raw);
    if (!n) return {};
    if (isFn(n)) {
      const own = ownBox(n);
      return own ? { to: [[own, true]] } : { f: enter(n, here) };
    }
    if (n.kind === K.Identifier) {
      const p = paramOf(n);
      if (p && !p.k) return { p: p.p, s: [p] };
      const to = answer(n).filter((l) => isFunctionId(l[0]));
      const s = parts(n), m = methodOf(n);
      return { ...(to.length ? { to } : {}), ...(s.some((x) => x !== null) ? { s } : {}), ...(m ? { m } : {}) };
    }
    if (n.kind === K.ObjectLiteralExpression) return { m: methodOf(n)! };
    // act('sil') gibi, fonksiyonu döndüren çağrılar
    if (n.kind === K.CallExpression || n.kind === K.PropertyAccessExpression) { const to = linksIn(n.kind === K.CallExpression ? n.expression : n.name); if (to.length) return { to }; }
    if (n.kind === K.ConditionalExpression && !parts(n).some((x) => x !== null)) { const to = linksIn(n); if (to.length) return { to }; }
    const s = parts(n);
    return s.some((x) => x !== null) ? { s } : {};
  };
  const enter = (n: AstNode, here: number): number => {
    let i = blockAt.get(n);
    if (i === undefined) {
      i = out.blocks.length;
      blockAt.set(n, i);
      out.blocks.push({ from: ownerAt(n.getStart(root)), line: line(n), in: here, to: [], p: [] });
    }
    return i;
  };

  /** Düğüm, sahibi olan fonksiyonun içinde bir döngüde mi? Döngünün üzerinde gezdiği liste döngü sayılmaz. */
  const inLoop = (n: AstNode): boolean => {
    for (let c = n, p = n.parent; p; c = p, p = p.parent) {
      if (p.kind === K.ForOfStatement || p.kind === K.ForInStatement) { if (c === p.statement) return true; }
      else if (p.kind === K.ForStatement) { if (c !== p.initializer) return true; }
      else if (p.kind === K.WhileStatement || p.kind === K.DoStatement) return true;
      else if (fnLike(p)) {
        const call = p.parent;
        if (isFn(p) && call?.kind === K.CallExpression && call.expression !== p && call.expression.kind === K.PropertyAccessExpression && EACH.has(String(call.expression.name.text))) return true;
        if (!isFn(p) || ownBox(p)) return false;
      }
    }
    return false;
  };

  /** Olayın bağlandığı öğenin okunur adı */
  const target = (raw: AstNode | undefined, depth = 0): string => {
    const n = bare(raw);
    if (!n || depth > 3) return '';
    if (n.kind === K.CallExpression) {
      const f = n.expression.kind === K.PropertyAccessExpression ? String(n.expression.name.text) : String(n.expression.text ?? '');
      const t = textOf(bare(n.arguments[0]));
      if (t !== null) return f === 'getElementById' ? '#' + t : t;
      return '';
    }
    if (n.kind === K.Identifier) {
      const c = constOf(String(n.text), n.pos);
      const found = c && target(c, depth + 1);
      return found && /^[#.\[]/.test(found) ? found : String(n.text);
    }
    return n.kind === K.PropertyAccessExpression ? String(n.name.text) : '';
  };
  /** Yazının bilinen bölümü; koşula göre değişiyorsa ilki */
  const words = (raw: AstNode): string => {
    const n = bare(raw)!;
    if (n.kind === K.ConditionalExpression) return words(n.whenTrue) || words(n.whenFalse);
    return brief(parts(n).map((p) => (typeof p === 'string' ? p : '…')).join(''));
  };
  /** Parametreyle gelen öğe */
  const lp = (raw: AstNode): { lp?: number } => {
    const n = bare(raw);
    const p = n?.kind === K.Identifier ? paramOf(n) : null;
    return p && !p.k ? { lp: p.p } : {};
  };
  /** h('button', { onclick }, 'Sil') çağrısındaki yazı */
  const labelNear = (obj: AstNode): string => {
    const call = obj.parent;
    if (call?.kind === K.JsxAttribute || call?.kind === K.JsxAttributes) {
      let el: AstNode | undefined = call;
      while (el && el.kind !== K.JsxElement && el.kind !== K.JsxSelfClosingElement) el = el.parent;
      const said = ((el?.children ?? []) as AstNode[]).filter((c) => c.kind === K.JsxText).map((c) => String(c.text).trim()).filter(Boolean).join(' ');
      return brief(said || (el ? `<${src((el.openingElement ?? el).tagName)}>` : ''));
    }
    if (call?.kind !== K.CallExpression) return '';
    const args = call.arguments as AstNode[];
    const said = args.slice(args.indexOf(obj) + 1).map((a) => textOf(bare(a))).filter((x): x is string => !!x && /[\p{L}\p{N}]/u.test(x)).join(' ');
    if (said) return brief(said);
    for (const p of obj.properties as AstNode[]) if (/^(?:title|aria-label|id)$/.test(propName(p.name))) { const t = textOf(bare(p.initializer)); if (t) return t; }
    const tag = textOf(bare(args[0]));
    return tag ? `<${tag}>` : '';
  };

  const routerIds = new Map<string, string>();
  /** express(), Router(), express.Router(), new Router() */
  const madeRouter = (raw: AstNode | undefined): 'app' | 'router' | null => {
    const n = bare(raw);
    if (n?.kind !== K.CallExpression && n?.kind !== K.NewExpression) return null;
    const f = src(n.expression).replace(/\s/g, '');
    if (/^(?:express|fastify|polka|restana)$/.test(f) || /^require\(['"]express['"]\)$/.test(f)) return 'app';
    return /(?:^|\.)Router$/.test(f) ? 'router' : null;
  };
  const collect = (n: AstNode): void => {
    if (n.kind === K.VariableDeclaration && n.name.kind === K.Identifier && n.initializer) {
      const name = String(n.name.text);
      const made = madeRouter(n.initializer);
      if (made) {
        const id = o.byRange.get(`${n.pos}:${n.end}`) ?? `${ownerAt(n.getStart(root))}::${name}`;
        routerIds.set(name, id);
        out.routers.push({ id, app: made === 'app', line: line(n) });
      }
      if (n.parent.kind === K.VariableDeclarationList && /^const\b/.test(src(n.parent))) {
        let scope: AstNode = n.parent;
        while (scope.parent && scope.kind !== K.Block && scope.kind !== K.SourceFile && !fnLike(scope)) scope = scope.parent;
        const at = consts.get(name) ?? [];
        at.push({ init: n.initializer, start: scope.pos, end: scope.end });
        consts.set(name, at);
      }
    }
    n.forEachChild((c) => (collect(c), undefined));
  };
  collect(root);

  const routerOf = (raw: AstNode | undefined): { id: string; certain: boolean } | null => {
    const n = bare(raw);
    if (n?.kind !== K.Identifier) return null;
    const name = String(n.text);
    const local = routerIds.get(name);
    if (local && !paramOf(n)) return { id: local, certain: true };
    const far = answer(n)[0];
    if (far) return { id: far[0], certain: true };
    return /^(?:app|router|server|routes?)$|(?:App|Router|Routes)$/.test(name) ? { id: `${o.file}::${name}`, certain: false } : null;
  };
  /** router.route('/x').get(…).post(…) zincirinin başı */
  const chain = (n: AstNode | undefined): { base: AstNode; path: AstNode | null } | null => {
    let x = bare(n);
    while (x?.kind === K.CallExpression && x.expression.kind === K.PropertyAccessExpression) {
      const f = String(x.expression.name.text);
      if (f === 'route' && x.arguments.length === 1) return { base: x.expression.expression, path: x.arguments[0] };
      if (!METHODS.has(f)) return null;
      x = bare(x.expression.expression);
    }
    return x ? { base: x, path: null } : null;
  };
  const pathsOf = (n: AstNode): (string | null)[] => {
    const x = bare(n)!;
    if (x.kind === K.ArrayLiteralExpression) return (x.elements as AstNode[]).flatMap(pathsOf);
    if (x.kind === K.RegularExpressionLiteral) return [null];
    const p = parts(x);
    return [p.length === 1 && typeof p[0] === 'string' ? p[0] : null];
  };
  const isPath = (n: AstNode): boolean => {
    const x = bare(n)!;
    if (x.kind === K.ArrayLiteralExpression) return (x.elements as AstNode[]).length > 0 && (x.elements as AstNode[]).every(isPath);
    if (x.kind === K.RegularExpressionLiteral) return true;
    const p = parts(x);
    return typeof p[0] === 'string' && (p[0] === '' || /^[/*:]/.test(p[0]));
  };
  const step = (n: AstNode, here: number): Step[] => {
    const x = bare(n)!;
    if (x.kind === K.ArrayLiteralExpression) return (x.elements as AstNode[]).flatMap((e) => step(e, here));
    const t = brief(isFn(x) ? '' : src(x));
    if (x.kind === K.CallExpression) {
      if (x.expression.kind === K.Identifier && x.expression.text === 'require' && x.arguments[0]) { const f = fileAt(x.arguments[0]); return [{ text: t, ...(f ? { file: f } : {}) }]; }
      const callee = x.expression.kind === K.PropertyAccessExpression ? x.expression.name : x.expression;
      const to = answer(callee);
      return [{ text: t, ...(to.length ? { to } : {}) }];
    }
    if (x.kind === K.Identifier) { const r = routerIds.get(String(x.text)); return [{ text: t, to: r ? [[r, true]] : answer(x) }]; }
    if (x.kind === K.PropertyAccessExpression) return [{ text: t, to: answer(x.name) }];
    return [{ text: t, ...arg(x, here) }];
  };

  const sqlAt = new Map<AstNode, number>();
  const sqlText = (n: AstNode, here: number): boolean => {
    let call: AstNode | undefined = n.parent;
    while (call && (call.kind === K.ParenthesizedExpression || call.kind === K.BinaryExpression || call.kind === K.ConditionalExpression)) call = call.parent;
    const f = call?.kind === K.CallExpression && call.expression !== n ? (call.expression.kind === K.PropertyAccessExpression ? String(call.expression.name.text) : String(call.expression.text ?? '')) : call?.kind === K.TaggedTemplateExpression ? 'sql' : '';
    const t = parts(n).map((p) => (typeof p === 'string' ? p : HOLE)).join('');
    if (t.length < 12 || !looksSql(t, QUERY.test(f))) return false;
    const use = parseSql(t);
    if (!use.tables.length && !use.open) return false;
    sqlAt.set(n, out.sql.length);
    out.sql.push({ from: ownerAt(n.getStart(root)), line: line(n), in: here, ...use, ...(f && RUN.test(f) && inLoop(n) ? { loop: line(n) } : {}) });
    return true;
  };
  const sqlInside = (n: AstNode): number | undefined => {
    const own = sqlAt.get(n);
    if (own !== undefined) return own;
    return n.forEachChild((c) => sqlInside(c));
  };

  const usedOutside = new Set<string>(), usedInside = new Set<string>();
  /** Olay işleyicisi olarak ya da başka bir fonksiyona verilen adlar */
  const handler = new Set<AstNode>();
  const passed = new Map<AstNode, { to: string; arg: number }>();
  const waiting: { call: AstNode; recv: AstNode }[] = [];
  const visit = (n: AstNode, here: number): void => {
    if (isFn(n) && !ownBox(n)) here = enter(n, here);
    else if (fnLike(n) && here >= 0) here = -1; // kendi kutusu olan iç fonksiyon
    switch (n.kind) {
      case K.StringLiteral: case K.NoSubstitutionTemplateLiteral: case K.TemplateExpression:
        if (sqlText(n, here)) { if (n.kind === K.TemplateExpression) for (const s of n.templateSpans as AstNode[]) visit(s.expression, here); return; }
        break;
      case K.BinaryExpression:
        if (n.operatorToken.kind === K.PlusToken && n.parent.kind !== K.BinaryExpression && sqlText(n, here)) return;
        // el.onclick = …
        if (n.operatorToken.kind === K.EqualsToken && n.left.kind === K.PropertyAccessExpression && /^on[a-z]+$/.test(String(n.left.name.text)) && n.right.kind !== K.NullKeyword)
          out.listeners.push({ from: ownerAt(n.getStart(root)), line: line(n), in: here, event: String(n.left.name.text).slice(2), label: target(n.left.expression), h: handle(n.right, here) });
        break;
      case K.NumericLiteral:
        if (n.text === '401' || n.text === '403') { const id = ownerAt(n.getStart(root)); if ((n.parent.kind === K.CallExpression || n.parent.kind === K.NewExpression) && !out.denies.some((d) => d[0] === id && String(d[1]) === n.text)) out.denies.push([id, n.text === '401' ? 401 : 403]); }
        return;
      case K.PropertyAccessExpression: {
        const base = n.expression as AstNode;
        if (base.kind === K.PropertyAccessExpression && base.name.text === 'env' && /^(?:process|import\.meta)$/.test(src(base.expression))) out.env.push({ name: String(n.name.text), from: ownerAt(n.getStart(root)), line: line(n) });
        break;
      }
      case K.ElementAccessExpression: {
        const name = textOf(n.argumentExpression);
        if (name && /^(?:process|import\.meta)\.env$/.test(src(n.expression))) out.env.push({ name, from: ownerAt(n.getStart(root)), line: line(n) });
        break;
      }
      case K.VariableDeclaration:
        // const { A, B } = process.env
        if (n.name.kind === K.ObjectBindingPattern && n.initializer && /^(?:process|import\.meta)\.env$/.test(src(n.initializer)))
          for (const e of n.name.elements as AstNode[]) { const name = propName(e.propertyName ?? e.name); if (name) out.env.push({ name, from: ownerAt(n.getStart(root)), line: line(e) }); }
        break;
      case K.PropertyAssignment: case K.ShorthandPropertyAssignment: {
        const name = propName(n.name);
        const m = /^on([A-Z]?[a-z]+)$/.exec(name);
        // Yalnızca öğe oluşturan çağrılardaki: h('button', { onclick })
        const made = n.parent.parent.kind === K.CallExpression && textOf(bare(n.parent.parent.arguments[0])) !== null;
        // Menü öğesi: { label: 'Sil', onClick }
        const item = made || !m ? null : (n.parent.properties as AstNode[]).find((p) => /^(?:label|text|title|name)$/.test(propName(p.name)));
        if (m && (made || item)) {
          const v = n.kind === K.ShorthandPropertyAssignment ? n.name : n.initializer;
          const said = item?.initializer ? words(item.initializer) : '';
          out.listeners.push({ from: ownerAt(n.getStart(root)), line: line(n), in: here, event: m[1]!.toLowerCase(), label: made ? labelNear(n.parent) : said, h: handle(v, here) });
        }
        break;
      }
      case K.JsxAttribute: {
        const m = /^on([A-Z]\w*)$/.exec(propName(n.name));
        const v = n.initializer?.expression as AstNode | undefined;
        if (m && v) out.listeners.push({ from: ownerAt(n.getStart(root)), line: line(n), in: here, event: m[1]!.toLowerCase(), label: labelNear({ parent: n } as unknown as AstNode), h: handle(v, here) });
        break;
      }
      case K.CallExpression: case K.NewExpression: call(n, here); break;
      case K.Identifier: {
        const links = answer(n);
        if (links.length) {
          const from = ownerAt(n.getStart(root));
          const given = passed.get(n);
          for (const [to] of links) {
            (here >= 0 || handler.has(n) || given ? usedInside : usedOutside).add(`${from}\n${to}`);
            if (here < 0 && given) out.handed.push({ edge: `${from}\n${to}`, ...given });
          }
          if (here >= 0) for (const l of links) if (l[0] !== from && isFunctionId(l[0])) for (let b = here; b >= 0; b = out.blocks[b]!.in) if (!out.blocks[b]!.to.some((x) => x[0] === l[0])) out.blocks[b]!.to.push(l);
        }
        return;
      }
    }
    n.forEachChild((c) => (visit(c, here), undefined));
  };

  const call = (n: AstNode, here: number): void => {
    const callee = bare(n.expression)!;
    const args = (n.arguments ?? []) as AstNode[];
    const access = callee.kind === K.PropertyAccessExpression;
    const name = access ? String(callee.name.text) : callee.kind === K.Identifier ? String(callee.text) : '';
    const from = ownerAt(n.getStart(root));
    // liste.map(ayrintiEkle)
    if (access && EACH.has(name) && args[0]?.kind === K.Identifier) { const to = answer(args[0]).filter((l) => isFunctionId(l[0])); if (to.length) out.loops.push({ from, line: line(callee.name), to }); }
    if (access && RUN.test(name) && inLoop(n)) waiting.push({ call: n, recv: callee.expression });

    // Rota
    if (access && METHODS.has(name) && args.length) {
      const c = chain(callee.expression);
      const r = c && routerOf(c.base);
      if (r && c) {
        const own = isPath(args[0]!);
        if (name === 'use' ? args.length > (own ? 1 : 0) : c.path || (own && args.length > 1)) {
          const paths = c.path ? pathsOf(c.path) : own ? pathsOf(args[0]!) : [''];
          out.routes.push({ router: r.id, certain: r.certain, method: name, paths, steps: args.slice(c.path || !own ? 0 : 1).flatMap((a) => step(a, here)), from, line: line(callee.name), pos: callee.name.getStart(root) });
        }
        return;
      }
    }
    // Olay
    if (access && args.length >= 2 && /^(?:addEventListener|on|one|live|bind)$/.test(name)) {
      const event = textOf(bare(args[0]));
      const el = name === 'addEventListener' || /^(?:\$|jQuery)\(/.test(src(callee.expression));
      if (event && el) {
        const second = args.length > 2 && name !== 'addEventListener' ? textOf(bare(args[1])) : null;
        out.listeners.push({ from, line: line(callee.name), in: here, event, label: second ?? target(callee.expression), ...(second === null ? lp(callee.expression) : {}), h: handle(second === null ? args[1] : args.at(-1), here) });
        return;
      }
    }
    if (callee.kind === K.Identifier) { const p = paramOf(callee); if (p && !p.k) for (let b = here; b >= 0; b = out.blocks[b]!.in) if (!out.blocks[b]!.p.includes(p.p)) out.blocks[b]!.p.push(p.p); }

    const to = answer(access ? callee.name : callee).filter((l) => isFunctionId(l[0]));
    let base = callee;
    while (base.kind === K.PropertyAccessExpression) base = base.expression;
    const global = base.kind === K.Identifier && !answer(base).length && NET.test(String(base.text)) && !paramOf(base);
    const beacon = name === 'sendBeacon' || (n.kind === K.NewExpression && name === 'EventSource');
    if (!to.length && !global && !beacon) return;
    if (to.length && inLoop(n)) out.loops.push({ from, line: line(n), to });
    const list = args.slice(0, 5).map((a) => arg(a, here));
    if (to.length) args.slice(0, 5).forEach((a, i) => { const x = bare(a)!; if (x.kind === K.Identifier) passed.set(x, { to: to[0]![0], arg: i }); });
    if (list.some((a) => a.f !== undefined || a.to)) args.slice(0, 5).forEach((a, i) => { const x = list[i]!, t = !x.to && x.f === undefined && !x.m && x.p === undefined ? target(a) : ''; if (t) x.n = t; });
    if (global || beacon) {
      if (base.text === '$' && !access) return;
      const verb = /^(?:get|post|put|patch|delete|head|ajax|getJSON)$/.exec(name)?.[0];
      if (/^(?:\$|jQuery)$/.test(String(base.text)) && (!verb || verb === 'ajax')) return;
      if (base.text === 'XMLHttpRequest' || (access && !verb && !beacon && base.text !== 'window')) return;
      const m: Part[] = beacon ? [name === 'sendBeacon' ? 'POST' : 'GET'] : verb ? [verb === 'getJSON' ? 'GET' : verb.toUpperCase()] : (list[1]?.m ?? (args[1] ? [null] : ['GET']));
      const url = list[0]?.s ?? [null];
      out.calls.push({ from, line: line(n), in: here, to: [], net: beacon ? name : String(base.text), args: [{ s: url, m }] });
    } else if (list.some((a) => a.f !== undefined || a.to || a.p !== undefined || a.m || a.s?.some((x) => typeof x !== 'string' || /^(?:\/|https?:)/.test(x) || /^[A-Z]{3,7}$/.test(x)))) out.calls.push({ from, line: line(n), in: here, to, args: list });
  };
  visit(root, -1);

  // const ekle = db.prepare('…') dışarıda, ekle.run() döngüde
  for (const w of waiting) {
    const r = bare(w.recv);
    const init = r?.kind === K.Identifier ? constOf(String(r.text), r.pos) : null;
    const i = init ? sqlInside(init) : r ? sqlInside(r) : undefined;
    if (i !== undefined) out.sql[i]!.loop ??= line(w.call);
  }
  out.inner = [...new Set(edges.map((e) => `${e.from}\n${e.to}`))].filter((k) => usedInside.has(k) && !usedOutside.has(k));
  const empty = !out.calls.length && !out.listeners.length && !out.routers.length && !out.routes.length && !out.sql.length && !out.env.length && !out.denies.length && !out.loops.length && !out.blocks.length;
  return empty ? null : out;
}
