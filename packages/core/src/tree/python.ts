import type { Def, Ex, Param, St, T, TypeD, Unit, Use } from './ir.ts';
import { field, kid, Symbols, type N, type Tree } from './parser.ts';

const BRANCH = /^(?:if_statement|elif_clause|for_statement|while_statement|except_clause|case_clause|conditional_expression|boolean_operator|for_in_clause|if_clause)$/;
const LIST = /^(?:list|List|set|Set|frozenset|FrozenSet|Sequence|MutableSequence|Iterable|Iterator|Collection|Generator|AsyncIterator|AsyncIterable|AsyncGenerator|deque|Deque|KeysView|ValuesView)$/;
const MAP = /^(?:dict|Dict|Mapping|MutableMapping|defaultdict|DefaultDict|OrderedDict|Counter)$/;

export function readPython(file: string, tree: Tree): Unit {
  const { text, root } = tree;
  const sy = new Symbols(tree, file, BRANCH);
  const tx = (n: N): string => text.slice(n.s, n.e);
  const u: Unit = { file, lang: 'python', lines: sy.lines, lineAt: sy.lineAt, symbols: [], bodyHash: '', pkg: '', uses: [], types: [], defs: [], vals: [], body: [] };

  const ext = (p: number): T => ({ n: ['*ext'], p });
  /** Tırnak içindeki tür: "Kayit", "list[Kayit]" */
  const quoted = (s: string, p: number): T => {
    const m = /^\s*([\w.]+)\s*(?:\[(.*)\])?\s*(?:\|.*)?$/s.exec(s);
    return m ? wrap(m[1]!.split('.'), m[2] ? m[2].split(/,(?![^[]*\])/).map((x) => quoted(x, p)) : undefined, p) : ext(p);
  };
  const wrap = (n: string[], a: T[] | undefined, p: number): T => {
    const l = n.at(-1)!;
    if (l === 'None') return { n: ['*none'], p };
    if (LIST.test(l)) return { n: ['*list'], p, a: a?.slice(0, 1) ?? [] };
    if (MAP.test(l)) return { n: ['*map'], p, a: a ?? [] };
    if (l === 'tuple' || l === 'Tuple') return a?.length === 2 && a[1]!.n[0] === '*ext' ? { n: ['*list'], p, a: [a[0]!] } : { n: ['*tup'], p, a: a ?? [] };
    if (/^(?:Optional|Annotated|Final|ClassVar|Required|NotRequired|ReadOnly)$/.test(l) && a?.[0]) return a[0];
    if (l === 'Union' && a) return a.find((x) => x.n[0] !== '*none') ?? ext(p);
    if ((l === 'Type' || l === 'type') && a) return { n: ['*cls'], p, a };
    if (l === 'Callable') return { n: ['*fn'], p, a: [a?.at(-1) ?? { n: ['*any'], p }] };
    if ((l === 'Awaitable' || l === 'Coroutine') && a) return a.at(-1)!;
    if (l === 'Any' || l === 'object') return { n: ['*any'], p };
    if (l === 'Literal') return ext(p);
    return { n, p, ...(a ? { a } : {}) };
  };
  const type = (n: N): T => {
    const p = n.s;
    switch (n.t) {
      case 'type': return n.c[0] ? type(n.c[0]) : ext(p);
      case 'identifier': return wrap([tx(n)], undefined, p);
      case 'attribute': return wrap(tx(n).replace(/\s/g, '').split('.'), undefined, n.c.at(-1)!.s);
      case 'none': return { n: ['*none'], p };
      case 'string': return quoted(tx(n).replace(/^\w*['"]+|['"]+$/g, ''), p);
      case 'generic_type': case 'subscript': { const t = n.c[0]!, a = (n.t === 'subscript' ? n.c.slice(1) : (n.c[1]?.c ?? [])).map(type); return wrap(tx(t).split('.'), a, t.s); }
      case 'binary_operator': case 'union_type': return n.c.map(type).find((x) => x.n[0] !== '*none') ?? ext(p);
      case 'list': return { n: ['*tup'], p, a: n.c.map(type) };
      default: return ext(p);
    }
  };
  const params = (n: N | undefined): { ps: Param[]; pre: Ex[] } => {
    const ps: Param[] = [], pre: Ex[] = [];
    let star = false;
    for (const p of n?.c ?? []) {
      const ty = field(p, 'type'), v = field(p, 'value'), nm = field(p, 'name') ?? (p.t === 'identifier' ? p : p.c[0]);
      if (v) pre.push(ex(v));
      if (p.t === 'keyword_separator' || (p.t === 'list_splat_pattern' && !p.c.length)) { star = true; continue; }
      if (p.t === 'positional_separator' || !nm) continue;
      const core = p.t === 'typed_parameter' ? p.c[0]! : p, rest = /splat/.test(core.t);
      const name = rest ? tx(core).replace(/^\*+/, '') : tx(nm);
      const t = ty && type(ty);
      ps.push({ n: name, t: rest ? (core.t === 'list_splat_pattern' ? { n: ['*list'], p: p.s, a: t ? [t] : [] } : { n: ['*map'], p: p.s, a: t ? [ext(p.s), t] : [] }) : t, ...(v || star ? { opt: true } : {}), ...(rest ? { rest } : {}) });
    }
    return { ps, pre };
  };

  const args = (n: N | undefined): { a: Ex[]; c: number | null } => {
    if (!n) return { a: [], c: 0 };
    if (n.t !== 'argument_list') return { a: [ex(n)], c: 1 };
    return { a: n.c.map((x) => ex(x.t === 'keyword_argument' ? field(x, 'value')! : x)), c: n.c.some((x) => /splat/.test(x.t)) ? null : n.c.length };
  };
  const comp = (n: N, w: 'list' | 'map'): Ex => {
    const b: St[] = [];
    for (const x of n.c.slice(1))
      if (x.t === 'for_in_clause') b.push({ k: 'let', n: target(field(x, 'left')!), v: ex(field(x, 'right')!), how: 'each' });
      else if (x.t === 'if_clause') b.push(...x.c.flatMap((c): St[] => [{ k: 'ex', e: ex(c) }, ...narrow(c)]));
    const v = n.c[0]!;
    return { k: 'comp', b, v: v.t === 'pair' ? { k: 'or', a: [ex(field(v, 'value')!)], x: ex(field(v, 'key')!) } : ex(v), w };
  };
  const ex = (n: N): Ex => {
    const p = n.s;
    switch (n.t) {
      case 'identifier': return { k: 'id', n: tx(n), p };
      case 'attribute': { const a = field(n, 'attribute')!; return { k: 'mem', o: ex(field(n, 'object')!), n: tx(a), p: a.s }; }
      case 'call': {
        const f = field(n, 'function')!, { a, c } = args(field(n, 'arguments'));
        if (f.t === 'identifier' && tx(f) === 'super') return { k: 'super' };
        if (f.t === 'identifier' && tx(f) === 'cast' && field(n, 'arguments')!.c.length === 2) return { k: 'cast', t: type(field(n, 'arguments')!.c[0]!), o: a[1]! };
        return { k: 'call', f: ex(f), a, c, p };
      }
      case 'await': return { k: 'wait', o: ex(n.c[0]!) };
      case 'lambda': return { k: 'fn', ps: params(field(n, 'parameters')).ps, b: [{ k: 'ret', e: ex(field(n, 'body')!) }] };
      case 'subscript': return { k: 'at', o: ex(field(n, 'value')!), i: n.c.filter((x) => x.f === 'subscript').map(ex) };
      case 'conditional_expression': return { k: 'or', a: [ex(n.c[0]!), ex(n.c[2]!)], x: ex(n.c[1]!) };
      case 'boolean_operator': return { k: 'or', a: n.c.map(ex) };
      case 'parenthesized_expression': case 'expression_statement': return n.c.length === 1 ? ex(n.c[0]!) : { k: 'seq', a: n.c.map(ex) };
      case 'list': case 'set': return { k: 'list', a: n.c.map(ex) };
      case 'tuple': case 'expression_list': case 'pattern_list': return { k: 'tup', a: n.c.map(ex) };
      case 'dictionary': return { k: 'map', a: n.c.flatMap((x) => (x.t === 'pair' ? [ex(field(x, 'key')!)] : [ex(x)])), v: n.c.flatMap((x) => (x.t === 'pair' ? [ex(field(x, 'value')!)] : [])) };
      case 'list_comprehension': case 'set_comprehension': case 'generator_expression': return comp(n, 'list');
      case 'dictionary_comprehension': return comp(n, 'map');
      case 'named_expression': return { k: 'let', s: { k: 'let', n: [tx(field(n, 'name')!)], v: ex(field(n, 'value')!), how: 'is' } };
      case 'keyword_argument': return ex(field(n, 'value')!);
      case 'list_splat': case 'dictionary_splat': return { k: 'seq', a: n.c.map(ex) };
      case 'string': case 'concatenated_string': { const inner = (x: N): Ex[] => x.c.flatMap((y) => (y.t === 'interpolation' ? y.c.filter((z) => z.f === 'expression').map(ex) : y.t === 'format_specifier' || y.t === 'string' ? inner(y) : [])); const a = inner(n); return a.length ? { k: 'or', a: [{ k: 'lit', n: 'str' }], x: { k: 'seq', a } } : { k: 'lit', n: 'str' }; }
      case 'yield': return { k: 'seq', a: n.c.map(ex) };
      default: return n.c.length ? { k: 'seq', a: n.c.map(ex) } : { k: 'lit' };
    }
  };
  const target = (n: N): string[] => (n.t === 'identifier' ? [tx(n)] : /^(?:pattern_list|tuple_pattern|list_pattern|tuple|list_splat_pattern|parenthesized_expression)$/.test(n.t) ? n.c.map((x) => (x.t === 'identifier' ? tx(x) : (target(x)[0] ?? '_'))) : ['_']);
  /** isinstance(x, Tur) doğruysa x artık o türdür. */
  const narrow = (n: N): St[] => {
    if (n.t === 'boolean_operator' && /\band\b/.test(text.slice(n.c[0]!.e, n.c[1]!.s))) return n.c.flatMap(narrow);
    if (n.t === 'parenthesized_expression') return n.c.flatMap(narrow);
    const a = field(n, 'arguments')?.c;
    if (n.t !== 'call' || tx(field(n, 'function')!) !== 'isinstance' || a?.[0]?.t !== 'identifier' || !a[1] || a[1].t === 'tuple') return [];
    return [{ k: 'let', n: [tx(a[0])], t: type(a[1]), how: 'is' }];
  };

  interface At { sym: string | null; name: string; own?: TypeD | undefined; self?: string | undefined; top?: boolean; /** Doğrudan sınıfın gövdesinde. */ body?: boolean }
  const uses = (n: N): Use[] => {
    const alias = (x: N): [string, string] => (x.t === 'aliased_import' ? [tx(field(x, 'name')!), tx(field(x, 'alias')!)] : [tx(x), '']);
    if (n.t === 'import_statement') return n.c.map((x) => { const [path, as] = alias(x); return { path, as, p: x.s }; });
    const m = field(n, 'module_name');
    const path = m ? tx(m).replace(/\s/g, '') : '__future__';
    if (kid(n, 'wildcard_import')) return [{ path, as: '', star: true, p: n.s }];
    return n.c.filter((x) => x.f === 'name').map((x) => { const [name, as] = alias(x); return { path, name, as: as || name, p: x.s }; });
  };
  const def = (n: N, at: At, whole: N, deco: Ex[], marks: string[]): Def => {
    const nm = tx(field(n, 'name')!), { ps, pre } = params(field(n, 'parameters')), r = field(n, 'return_type'), body = field(n, 'body')!;
    const st = marks.includes('staticmethod'), method = !!at.own && !!at.body;
    const self = method && !st && ps[0] ? ps[0].n : undefined;
    const d: Def = { id: '', n: nm, file, own: method ? at.own : undefined, self, ps: self ? ps.slice(1) : ps, r: r && type(r), b: [], pre: [...deco, ...pre], ...(st ? { st } : {}), ...(marks.some((m) => /(?:^|\.)(?:cached_)?property$/.test(m)) ? { prop: true } : {}) };
    if (marks.includes('classmethod')) d.st = true;
    if (method && nm === '__init__') {
      d.id = at.own!.id;
      const s = sy.list.find((x) => x.id === d.id)!;
      s.params = { min: d.ps.filter((p) => !p.opt && !p.rest).length, max: d.ps.some((p) => p.rest) ? null : d.ps.length };
      s.complexity = 1;
    } else d.id = sy.add(at.name ? `${at.name}.${nm}` : nm, method ? 'method' : 'function', whole, at.sym, !nm.startsWith('_'), d.ps, body);
    const inner: At = { sym: d.id, name: method && nm === '__init__' ? at.name : at.name ? `${at.name}.${nm}` : nm, own: at.own, self: self ?? at.self };
    d.b = block(body, inner);
    return d;
  };
  const cls = (n: N, at: At, whole: N, deco: Ex[]): TypeD => {
    const nm = tx(field(n, 'name')!), name = at.name ? `${at.name}.${nm}` : nm;
    const id = sy.add(name, 'class', whole, at.sym, !nm.startsWith('_'));
    const sup = (field(n, 'superclasses')?.c ?? []).filter((x) => x.t !== 'keyword_argument');
    const d: TypeD = { id, n: nm, file, ns: '', kind: 'class', outer: at.body ? at.own : undefined, bases: sup.map(type), gens: [], defs: [], fields: [], loose: [], pre: deco, body: [], p: field(n, 'name')!.s };
    d.body = block(field(n, 'body')!, { sym: id, name, own: d, body: true });
    return d;
  };
  const block = (n: N, at: At): St[] => n.c.flatMap((x) => st(x, at));
  const st = (n: N, at: At): St[] => {
    switch (n.t) {
      case 'import_statement': case 'import_from_statement': case 'future_import_statement': {
        const all = uses(n);
        if (at.top) return (u.uses.push(...all), []);
        return all.map((x) => ({ k: 'use', u: x }));
      }
      case 'decorated_definition': {
        const deco = n.c.filter((x) => x.t === 'decorator').flatMap((x) => x.c), d = field(n, 'definition')!;
        return define(d, at, n, deco.map(ex), deco.map(tx));
      }
      case 'function_definition': case 'class_definition': return define(n, at, n, [], []);
      case 'expression_statement': return n.c.flatMap((x): St[] => (x.t === 'assignment' ? assign(x, at) : x.t === 'yield' ? (x.c[0] ? [{ k: 'yield', e: ex(x.c[0]) }] : []) : [{ k: 'ex', e: ex(x) }]));
      case 'return_statement': return n.c[0] ? [{ k: 'ret', e: ex(n.c[0]) }] : [];
      case 'for_statement': return [{ k: 'let', n: target(field(n, 'left')!), v: ex(field(n, 'right')!), how: 'each' }, ...n.c.filter((x) => x.f !== 'left' && x.f !== 'right').flatMap((x) => st(x, at))];
      case 'if_statement': case 'elif_clause': case 'while_statement': {
        const cond = field(n, 'condition')!, rest = n.c.filter((x) => x !== cond);
        const known = narrow(cond), first = rest.find((x) => x.t === 'block');
        return [{ k: 'ex', e: ex(cond) }, ...rest.flatMap((x): St[] => (x === first && known.length ? [{ k: 'blk', b: [...known, ...st(x, at)] }] : st(x, at)))];
      }
      case 'with_statement': return [...(kid(n, 'with_clause')?.c ?? []).flatMap((i): St[] => { const v = field(i, 'value') ?? i.c[0]!; return as(v); }), ...st(field(n, 'body')!, at)];
      case 'except_clause': case 'except_group_clause': return n.c.flatMap((x) => (x.t === 'as_pattern' ? as(x, true) : x.t === 'block' ? st(x, at) : [{ k: 'ex', e: ex(x) } as St]));
      case 'block': case 'else_clause': case 'finally_clause': case 'try_statement': return block(n, at);
      case 'match_statement': return [...n.c.filter((x) => x.f === 'subject').map((x): St => ({ k: 'ex', e: ex(x) })), ...(field(n, 'body')?.c ?? []).flatMap((c) => c.c.flatMap((x) => (x.t === 'block' ? st(x, at) : x.t === 'case_pattern' ? patterns(x) : [{ k: 'ex', e: ex(x) } as St])))];
      case 'global_statement': return [{ k: 'glob', n: n.c.map(tx) }];
      case 'nonlocal_statement': case 'pass_statement': case 'break_statement': case 'continue_statement': case 'type_alias_statement': return [];
      default: return [{ k: 'ex', e: ex(n) }];
    }
  };
  const patterns = (n: N): St[] => (n.t === 'class_pattern' ? [{ k: 'ex', e: ex({ ...n.c[0]!, t: n.c[0]!.c.length > 1 ? 'attribute' : 'identifier' }) }, ...n.c.slice(1).flatMap(patterns)] : n.t === 'dotted_name' && n.c.length === 1 ? [{ k: 'let', n: [tx(n)], how: 'is' }] : n.c.flatMap(patterns));
  const as = (v: N, error = false): St[] => {
    if (v.t !== 'as_pattern') return [{ k: 'ex', e: ex(v) }];
    const names = v.c.filter((x) => x.t === 'as_pattern_target').flatMap((x) => (x.c[0] ? target(x.c[0]) : [tx(x)])), val = v.c[0]!;
    if (error) return val.t === 'tuple' ? [{ k: 'ex', e: ex(val) }, { k: 'let', n: names, how: 'is' }] : [{ k: 'let', n: names, t: type(val), how: 'is' }];
    return [{ k: 'let', n: names, v: ex(val), how: names.length > 1 ? 'tuple' : 'is' }];
  };
  const seen = new Set<string>();
  const assign = (n: N, at: At): St[] => {
    const l = field(n, 'left')!, ty = field(n, 'type'), r = field(n, 'right');
    const t = ty && type(ty);
    if (r?.t === 'assignment') { const deep = assign(r, at), v = ((): Ex => { let x = r; while (field(x, 'right')?.t === 'assignment') x = field(x, 'right')!; return ex(field(x, 'right')!); })(); return [...deep, ...one(l, t, v, at, n)]; }
    return one(l, t, r && (r.t === 'yield' ? { k: 'seq', a: r.c.map(ex) } : ex(r)), at, n);
  };
  const one = (l: N, t: T | undefined, v: Ex | undefined, at: At, whole: N): St[] => {
    if (l.t === 'attribute' && at.own && at.self && field(l, 'object')!.t === 'identifier' && tx(field(l, 'object')!) === at.self) return [{ k: 'setf', n: tx(field(l, 'attribute')!), t, v }];
    if (l.t === 'attribute' || l.t === 'subscript') return [...(v ? [{ k: 'ex', e: v } as St] : []), { k: 'ex', e: ex(l) }];
    const names = target(l);
    if (at.top) {
      const fresh = names.filter((x) => x !== '_' && !seen.has(x) && !/^__\w+__$/.test(x));
      if (l.t === 'identifier' && fresh.length) {
        seen.add(fresh[0]!);
        u.vals.push({ id: sy.add(fresh[0]!, 'variable', whole, null, !fresh[0]!.startsWith('_')), n: fresh[0]!, t, v, how: 'is', i: 0 });
        return [];
      }
      if (fresh.length) {
        fresh.forEach((x) => (seen.add(x), u.vals.push({ id: sy.add(x, 'variable', whole, null, !x.startsWith('_')), n: x, v: v?.k === 'tup' ? v.a[names.indexOf(x)] : v, how: v?.k === 'tup' ? 'is' : 'tuple', i: names.indexOf(x) })));
        return [];
      }
      return v ? [{ k: 'ex', e: v }] : [];
    }
    if (at.own && at.body) for (const x of names) at.own.fields.push({ n: x, t, v: names.length === 1 ? v : undefined, st: true });
    if (names.length === 1 || v?.k !== 'tup' || v.a.length !== names.length) return [{ k: 'let', n: names, t, v, how: names.length > 1 ? 'tuple' : 'is' }];
    return names.map((x, i) => ({ k: 'let', n: [x], v: (v as { a: Ex[] }).a[i]!, how: 'is' }));
  };
  const define = (n: N, at: At, whole: N, deco: Ex[], marks: string[]): St[] => {
    if (n.t === 'class_definition') {
      const c = cls(n, at, whole, deco);
      u.types.push(c);
      if (at.sym !== null && !at.body) c.ns = at.sym;
      return [];
    }
    const d = def(n, at, whole, deco, marks);
    if (at.own && at.body) return (d.id === at.own.id ? at.own.loose.push(d) : at.own.defs.push(d), []);
    if (at.top) return (u.defs.push(d), []);
    return [{ k: 'def', d }];
  };
  u.body = block(root, { sym: null, name: '', top: true });
  return Object.assign(u, sy.finish());
}
