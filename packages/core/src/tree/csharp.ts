import type { Def, Ex, Param, St, T, TypeD, Unit } from './ir.ts';
import { field, kid, Symbols, type N, type Tree } from './parser.ts';

const BRANCH = /^(?:if_statement|for_statement|foreach_statement|while_statement|do_statement|switch_section|switch_expression_arm|catch_clause|conditional_expression)$/;
const LIST = /^(?:List|IList|IEnumerable|ICollection|IReadOnlyList|IReadOnlyCollection|HashSet|ISet|IReadOnlySet|SortedSet|Queue|Stack|LinkedList|ObservableCollection|ReadOnlyCollection|ReadOnlyObservableCollection|Collection|ConcurrentBag|ConcurrentQueue|ConcurrentStack|IQueryable|IOrderedEnumerable|ImmutableArray|ImmutableList|ImmutableHashSet|FrozenSet|Span|ReadOnlySpan|Memory|ReadOnlyMemory|IAsyncEnumerable|IEnumerator|PriorityQueue|BlockingCollection|Channel|ChannelReader|ArraySegment)$/;
const MAP = /^(?:Dictionary|IDictionary|IReadOnlyDictionary|SortedDictionary|SortedList|ConcurrentDictionary|ImmutableDictionary|FrozenDictionary|ILookup)$/;
const TYPES = /^(?:class|struct|record|interface|enum|delegate|record_struct)_declaration$/;

export function readCSharp(file: string, tree: Tree): Unit {
  const { text, root } = tree;
  const sy = new Symbols(tree, file, BRANCH);
  const tx = (n: N): string => text.slice(n.s, n.e);
  const u: Unit = { file, lang: 'csharp', lines: sy.lines, lineAt: sy.lineAt, symbols: [], bodyHash: '', pkg: '', uses: [], types: [], defs: [], vals: [], body: [] };

  const wrap = (n: string[], a: T[] | undefined, p: number): T => {
    const l = n.at(-1)!;
    if (a && LIST.test(l)) return { n: ['*list'], p, a: a.slice(0, 1) };
    if (a && MAP.test(l)) return { n: ['*map'], p, a };
    if (l === 'Nullable' && a) return a[0]!;
    if (l === 'Func' && a) return { n: ['*fn'], p, a };
    if ((l === 'Action' || l === 'Predicate' || l === 'EventHandler') && a) return { n: ['*fn'], p, a: [...(l === 'EventHandler' ? [{ n: ['*ext'], p }] : []), ...a, { n: ['*ext'], p }] };
    return { n, p, ...(a ? { a } : {}) };
  };
  const type = (n: N | undefined): T => {
    if (!n) return { n: ['*ext'], p: 0 };
    const p = n.s;
    switch (n.t) {
      case 'identifier': return wrap([tx(n)], undefined, p);
      case 'predefined_type': return { n: ['*ext', tx(n)], p };
      case 'qualified_name': { const q = type(field(n, 'qualifier')), t = type(field(n, 'name')); return t.n[0]!.startsWith('*') ? t : { ...t, n: [...q.n, ...t.n] }; }
      case 'alias_qualified_name': return type(field(n, 'name') ?? n.c.at(-1));
      case 'generic_name': return wrap([tx(n.c[0]!)], (kid(n, 'type_argument_list')?.c ?? []).map(type), p);
      case 'nullable_type': case 'ref_type': case 'scoped_type': case 'pointer_type': return type(field(n, 'type') ?? n.c.at(-1));
      case 'array_type': return { n: ['*list'], p, a: [type(field(n, 'type'))] };
      case 'tuple_type': return { n: ['*tup'], p, a: n.c.map((x) => type(field(x, 'type') ?? x)) };
      case 'dynamic_type': return { n: ['*any'], p };
      default: return { n: ['*ext'], p };
    }
  };
  /** `var` ise boş. */
  const given = (n: N | undefined): T | undefined => (!n || n.t === 'implicit_type' ? undefined : type(n));
  const mods = (n: N): string[] => n.c.filter((x) => x.t === 'modifier').map(tx);
  const gens = (n: N): { n: string; t?: T }[] => {
    const bound = new Map(n.c.filter((x) => x.t === 'type_parameter_constraints_clause').map((c) => [tx(c.c[0]!), c.c.slice(1).map((x) => x.c[0]).find((x) => x && /name|identifier/.test(x.t))]));
    return (kid(n, 'type_parameter_list')?.c ?? []).map((g) => { const nm = tx(field(g, 'name') ?? g.c.at(-1)!), b = bound.get(nm); return { n: nm, ...(b ? { t: type(b) } : {}) }; });
  };
  const pre: Ex[] = [];
  const params = (n: N | undefined): Param[] => {
    if (!n) return [];
    if (n.t === 'implicit_parameter' || n.t === 'identifier') return [{ n: tx(n) }];
    const out: Param[] = n.c.filter((x) => x.t === 'parameter').map((x) => {
      const nm = field(x, 'name'), ty = given(field(x, 'type')), v = x.c.find((y) => !y.f && y.t !== 'modifier' && y.t !== 'attribute_list');
      if (v) pre.push(ex(v));
      return { n: nm ? tx(nm) : '_', t: ty, ...(v ? { opt: true } : {}), ...(mods(x).includes('params') ? { rest: true } : {}) };
    });
    const rest = field(n, 'name');
    if (rest) out.push({ n: tx(rest), t: type(field(n, 'type')), rest: true });
    if (!out.length) for (const x of n.c) if (x.t === 'implicit_parameter' || x.t === 'identifier') out.push({ n: tx(x) });
    return out;
  };

  const args = (n: N | undefined): Ex[] => (n?.c ?? []).map((a) => (a.c.length ? ex(a.c.at(-1)!) : { k: 'lit' }));
  /** `a?.B` içindeki `.B`, a'nın üyesidir. */
  const bound: Ex[] = [];
  const mem = (o: Ex, name: N): Ex => (name.t === 'generic_name' ? { k: 'mem', o, n: tx(name.c[0]!), p: name.s, a: (kid(name, 'type_argument_list')?.c ?? []).map(type) } : { k: 'mem', o, n: tx(name), p: name.s });
  const init = (n: N | undefined): Ex[] => (n?.c ?? []).map((x) => (x.t === 'assignment_expression' ? { k: 'seq', a: [value(field(x, 'right')!)] } : x.t === 'initializer_expression' ? { k: 'seq', a: init(x) } : ex(x)));
  const value = (n: N): Ex => (n.t === 'initializer_expression' ? { k: 'seq', a: init(n) } : ex(n));
  const lets = (names: string[], how: 'is' | 'tuple', t?: T): Ex => ({ k: 'let', s: { k: 'let', n: names, how, t }, out: true });
  const tupleNames = (n: N): string[] => n.c.map((x) => (x.t === 'tuple_pattern' ? '_' : tx(x)));
  const pattern = (n: N, subject: Ex | null): St[] => {
    switch (n.t) {
      case 'declaration_pattern': { const t = given(field(n, 'type')), nm = field(n, 'name'); return [{ k: 'let', n: [nm && nm.t !== 'discard' ? tx(nm) : '_'], t, ...(t ? {} : { v: subject ?? undefined }), how: 'is' }]; }
      case 'recursive_pattern': {
        const t = field(n, 'type'), nm = field(n, 'name');
        return [...(t ? [{ k: 'ex', e: { k: 'type', t: type(t) } } as St] : []), ...n.c.filter((x) => /clause$/.test(x.t)).flatMap((x) => x.c).flatMap((x): St[] => {
          if (x.t !== 'subpattern' || x.c.length < 2) return x.c.length && x.t === 'subpattern' ? pattern(x.c[0]!, null) : pattern(x, null);
          // { Ad: … } ve { Tema.Gecerli: … } : özelliğin kendisi de kullanılmış olur.
          const base: Ex | null = t ? { k: 'cast', t: type(t), o: null } : subject;
          const key = x.c[0]!, path = key.t === 'identifier' ? [key] : /member_access|qualified/.test(key.t) ? key.c : [];
          const own = base && path.length ? path.reduce<Ex>((o, y) => mem(o, y), base) : null;
          return [...(own ? [{ k: 'ex', e: own } as St] : []), ...pattern(x.c[1]!, own)];
        }), ...(nm ? [{ k: 'let', n: [tx(nm)], ...(t ? { t: type(t) } : { v: subject ?? undefined }), how: 'is' } as St] : [])];
      }
      case 'var_pattern': return [{ k: 'let', n: n.c.map(tx), v: subject ?? undefined, how: 'is' }];
      case 'type_pattern': return [{ k: 'ex', e: { k: 'type', t: type(field(n, 'type') ?? n.c[0]) } }];
      case 'constant_pattern': case 'relational_pattern': return n.c.map((x) => ({ k: 'ex', e: ex(x) }));
      case 'discard': return [];
      default: return n.c.flatMap((x) => pattern(x, subject));
    }
  };
  /** Kalıbın tanıttığı adlar deyimin kalanında da görünür. */
  const patternEx = (o: N, p: N): Ex => {
    const s = ex(o);
    return { k: 'seq', a: [s, ...pattern(p, s).map((x): Ex => (x.k === 'let' ? { k: 'let', s: x } : (x as { e: Ex }).e))] };
  };
  const ex = (n: N): Ex => {
    const p = n.s;
    switch (n.t) {
      case 'identifier': return { k: 'id', n: tx(n), p };
      case 'generic_name': return { k: 'id', n: tx(n.c[0]!), p, a: (kid(n, 'type_argument_list')?.c ?? []).map(type) };
      case 'this': return { k: 'this' };
      case 'base': return { k: 'super' };
      case 'qualified_name': return mem(ex(field(n, 'qualifier')!), field(n, 'name')!);
      case 'predefined_type': return { k: 'lit', n: tx(n) };
      case 'member_access_expression': { const o = field(n, 'expression') ?? n.c.find((x) => x.t === 'this' || x.t === 'base'), nm = field(n, 'name')!; return mem(o ? ex(o) : { k: text.startsWith('base', p) ? 'super' : 'this' }, nm); }
      case 'conditional_access_expression': { bound.push(ex(field(n, 'condition')!)); const r = ex(n.c.at(-1)!); bound.pop(); return r; }
      case 'member_binding_expression': return mem(bound.at(-1) ?? { k: 'lit' }, field(n, 'name')!);
      case 'element_binding_expression': { const o = bound.at(-1); return o ? { k: 'at', o, i: args(n) } : { k: 'list', a: args(n) }; }
      case 'invocation_expression': {
        const f = field(n, 'function')!, l = field(n, 'arguments')!, a = args(l);
        if (f.t === 'identifier' && tx(f) === 'nameof') return { k: 'or', a: [{ k: 'lit', n: 'string' }], x: { k: 'seq', a } };
        return { k: 'call', f: ex(f), a, c: l.c.length, p };
      }
      case 'object_creation_expression': { const l = field(n, 'arguments'); return { k: 'new', t: type(field(n, 'type')), a: args(l), c: l?.c.length ?? 0, i: init(field(n, 'initializer') ?? kid(n, 'initializer_expression')), p }; }
      case 'implicit_object_creation_expression': { const l = kid(n, 'argument_list'); return { k: 'new', t: null, a: args(l), c: l?.c.length ?? 0, i: init(kid(n, 'initializer_expression')), p }; }
      case 'array_creation_expression': return { k: 'or', a: [{ k: 'cast', t: type(field(n, 'type')), o: null }], x: { k: 'seq', a: [...n.c.flatMap((t) => (t.t === 'array_type' ? (field(t, 'rank')?.c ?? []).map(ex) : [])), ...init(kid(n, 'initializer_expression'))] } };
      case 'implicit_array_creation_expression': case 'implicit_stackalloc_expression': case 'collection_expression': return { k: 'list', a: init(kid(n, 'initializer_expression') ?? n) };
      case 'initializer_expression': return { k: 'list', a: init(n) };
      case 'anonymous_object_creation_expression': return { k: 'seq', a: n.c.filter((x) => x.f !== 'name').map(ex) };
      case 'lambda_expression': { const b = field(n, 'body')!; return { k: 'fn', ps: params(field(n, 'parameters')), b: b.t === 'block' ? st(b) : [{ k: 'ret', e: ex(b) }] }; }
      case 'anonymous_method_expression': return { k: 'fn', ps: params(field(n, 'parameters')), b: n.c.filter((x) => x.t === 'block').flatMap(st) };
      case 'await_expression': return { k: 'wait', o: ex(n.c[0]!) };
      case 'cast_expression': return { k: 'cast', t: type(field(n, 'type')), o: ex(field(n, 'value') ?? n.c.at(-1)!) };
      case 'as_expression': return { k: 'cast', t: type(field(n, 'right')), o: ex(field(n, 'left')!) };
      case 'is_expression': return { k: 'seq', a: [ex(field(n, 'left')!), { k: 'type', t: type(field(n, 'right')) }] };
      case 'typeof_expression': case 'sizeof_expression': return { k: 'or', a: [{ k: 'lit' }], x: { k: 'type', t: type(field(n, 'type')) } };
      case 'default_expression': return n.c[0] ? { k: 'cast', t: type(n.c[0]), o: null } : { k: 'lit' };
      case 'is_pattern_expression': return patternEx(field(n, 'expression')!, field(n, 'pattern')!);
      case 'switch_expression': {
        const s = ex(n.c[0]!);
        return { k: 'or', a: n.c.slice(1).filter((x) => x.t === 'switch_expression_arm').map((a): Ex => ({ k: 'comp', b: a.c.slice(0, -1).flatMap((x): St[] => (x.t === 'when_clause' ? x.c.map((y) => ({ k: 'ex', e: ex(y) })) : pattern(x, s))), v: ex(a.c.at(-1)!), w: 'one' })), x: s };
      }
      case 'conditional_expression': return { k: 'or', a: [ex(field(n, 'consequence')!), ex(field(n, 'alternative')!)], x: ex(field(n, 'condition')!) };
      case 'binary_expression': { const a = [ex(field(n, 'left')!), ex(field(n, 'right')!)]; return /\?\?/.test(text.slice(n.c[0]!.e, n.c[1]!.s)) ? { k: 'or', a } : { k: 'seq', a }; }
      case 'assignment_expression': { const l = field(n, 'left')!, r = field(n, 'right')!; return { k: 'call', f: { k: 'id', n: '=', p }, a: [ex(l), ex(r)], c: null, p }; }
      case 'postfix_unary_expression': case 'parenthesized_expression': case 'ref_expression': case 'checked_expression': case 'throw_expression': return n.c[0] ? ex(n.c[0]) : { k: 'lit' };
      case 'prefix_unary_expression': case 'range_expression': return { k: 'seq', a: n.c.map(ex) };
      case 'element_access_expression': return { k: 'at', o: ex(field(n, 'expression')!), i: args(field(n, 'subscript') ?? n.c[1]), p };
      case 'tuple_expression': { const all = args(n); return { k: 'tup', a: all }; }
      case 'declaration_expression': { const nm = field(n, 'name'), t = given(field(n, 'type')); return nm ? lets([tx(nm)], 'is', t) : lets(tupleNames(n.c.at(-1)!), 'tuple', t); }
      case 'with_expression': {
        const o = ex(n.c[0]!), set = n.c.slice(1).flatMap((x) => (x.t === 'with_initializer' ? [x] : x.c.filter((y) => y.t === 'with_initializer')));
        return { k: 'or', a: [o], x: { k: 'seq', a: set.flatMap((x) => [mem(o, x.c[0]!), ...x.c.slice(1).map(ex)]) } };
      }
      case 'interpolated_string_expression': return { k: 'or', a: [{ k: 'lit', n: 'string' }], x: { k: 'seq', a: n.c.filter((x) => x.t === 'interpolation').flatMap((x) => x.c.filter((y) => !/^interpolation_/.test(y.t))).map(ex) } };
      case 'string_literal': case 'verbatim_string_literal': case 'raw_string_literal': return { k: 'lit', n: 'string' };
      case 'integer_literal': return { k: 'lit', n: 'int' };
      case 'boolean_literal': return { k: 'lit', n: 'bool' };
      case 'query_expression': {
        const b: St[] = []; let v: Ex = { k: 'lit' };
        for (const c of n.c)
          if (c.t === 'from_clause' || c.t === 'join_clause') { const nm = field(c, 'name'), rest = c.c.filter((x) => x !== nm && x.f !== 'type'); if (nm && rest[0]) b.push({ k: 'let', n: [tx(nm)], v: ex(rest[0]), how: 'each' }, ...rest.slice(1).map((x): St => ({ k: 'ex', e: ex(x) }))); }
          else if (c.t === 'let_clause') { const nm = field(c, 'name') ?? c.c[0]!; b.push({ k: 'let', n: [tx(nm)], v: ex(c.c.at(-1)!), how: 'is' }); }
          else if (c.t === 'select_clause') v = ex(c.c[0]!);
          else b.push(...c.c.map((x): St => ({ k: 'ex', e: ex(x) })));
        return { k: 'comp', b, v, w: 'list' };
      }
      default: return n.c.length && !/literal|modifier/.test(n.t) ? { k: 'seq', a: n.c.map(ex) } : { k: 'lit' };
    }
  };
  /** `Depo d = new();` : türü solundan alır. */
  const typed = (n: N, t: T | undefined): Ex => { const e = ex(n); return e.k === 'new' && !e.t && t ? { ...e, t } : e; };
  const declared = (n: N): { n: string[]; t?: T | undefined; v?: Ex | undefined }[] => {
    const t = given(field(n, 'type'));
    return n.c.filter((x) => x.t === 'variable_declarator').map((d) => {
      const nm = field(d, 'name'), tp = kid(d, 'tuple_pattern'), v = d.c.find((x) => x !== nm && x !== tp && x.t !== 'bracketed_argument_list');
      return { n: nm ? [tx(nm)] : tp ? tupleNames(tp) : ['_'], t, v: v && typed(v, t) };
    });
  };
  let local: ((n: N) => St) | null = null;
  const st = (n: N): St[] => {
    switch (n.t) {
      case 'block': case 'switch_body': return [{ k: 'blk', b: n.c.flatMap(st) }];
      case 'arrow_expression_clause': return [{ k: 'ret', e: ex(n.c[0]!) }];
      case 'local_declaration_statement': case 'using_statement': case 'fixed_statement': case 'for_statement': case 'do_statement': case 'while_statement': case 'lock_statement': case 'try_statement': case 'finally_clause': case 'checked_statement': case 'unsafe_statement': case 'labeled_statement': case 'if_statement': case 'global_statement': {
        const b = n.c.filter((x) => x.t !== 'modifier').flatMap(st);
        return n.t === 'using_statement' || n.t === 'for_statement' ? [{ k: 'blk', b }] : b;
      }
      case 'variable_declaration': return declared(n).map((d) => ({ k: 'let', n: d.n, t: d.t, v: d.v, how: d.n.length > 1 ? 'tuple' : 'is' }));
      case 'expression_statement': case 'yield_statement': return n.c.map((x) => ({ k: n.t === 'yield_statement' ? 'yield' : 'ex', e: ex(x) }));
      case 'return_statement': return n.c[0] ? [{ k: 'ret', e: ex(n.c[0]) }] : [];
      case 'foreach_statement': { const l = field(n, 'left')!, t = given(field(n, 'type')); return [{ k: 'blk', b: [{ k: 'let', n: l.t === 'tuple_pattern' ? tupleNames(l) : [tx(l)], t, v: ex(field(n, 'right')!), how: 'each' }, ...st(field(n, 'body')!)] }]; }
      case 'switch_statement': { const s = ex(field(n, 'value')!); return [{ k: 'ex', e: s }, ...(field(n, 'body')?.c ?? []).map((c): St => ({ k: 'blk', b: c.c.flatMap((x) => (/pattern$/.test(x.t) ? pattern(x, s) : x.t === 'when_clause' ? x.c.map((y): St => ({ k: 'ex', e: ex(y) })) : st(x))) }))]; }
      case 'catch_clause': return [{ k: 'blk', b: n.c.flatMap((x): St[] => { if (x.t !== 'catch_declaration') return x.t === 'catch_filter_clause' ? x.c.map((y) => ({ k: 'ex', e: ex(y) })) : st(x); const nm = field(x, 'name'); return [{ k: 'let', n: [nm ? tx(nm) : '_'], t: type(field(x, 'type')), how: 'is' }]; }) }];
      case 'local_function_statement': return local ? [local(n)] : [];
      case 'break_statement': case 'continue_statement': case 'empty_statement': case 'goto_statement': case 'preproc_if': case 'preproc_region': case 'preproc_endregion': case 'preproc_pragma': return n.t === 'preproc_if' ? n.c.slice(1).flatMap(st) : [];
      case 'preproc_else': case 'preproc_elif': return n.c.flatMap(st);
      default: return [{ k: 'ex', e: ex(n) }];
    }
  };
  const attrs = (n: N): Ex[] => n.c.filter((x) => x.t === 'attribute_list').flatMap((l) => l.c.filter((x) => x.t === 'attribute')).flatMap((a): Ex[] => { const nm = field(a, 'name')!; const t = type(nm); return [{ k: 'type', t: { ...t, n: [...t.n.slice(0, -1), t.n.at(-1)! + 'Attribute'] } }, ...(kid(a, 'attribute_argument_list')?.c ?? []).flatMap((x) => (x.c.length ? [ex(x.c.at(-1)!)] : []))]; });

  /** Gövdesi olan her şey: yöntem, özellik, kurucu, işleç. */
  const def = (n: N, id: string, name: string, own: TypeD | undefined, ps: Param[], r: T | undefined, bodies: N[]): Def => {
    const m = mods(n), defaults = pre.splice(0);
    let count = 0;
    const outer = local, base = id.slice(id.indexOf('#') + 1);
    local = (x) => {
      const nm = tx(field(x, 'name')!), lp = params(field(x, 'parameters'));
      const lid = sy.add(`${base}.${nm}`, 'function', x, id, false, lp, field(x, 'body') ?? x);
      count++;
      return { k: 'def', d: def(x, lid, nm, own, lp, type(field(x, 'type')), [field(x, 'body')!].filter(Boolean)) };
    };
    const b = bodies.flatMap((x) => (x.t === 'block' ? x.c.flatMap(st) : st(x)));
    local = outer;
    void count;
    return { id, n: name, file, own, ps, r, b, pre: [...attrs(n), ...defaults], gens: gens(n), ...(m.includes('static') || m.includes('const') ? { st: true } : {}), ...(m.includes('override') ? { over: true } : {}) };
  };
  const shown = (m: string[], iface: boolean): boolean => iface || m.includes('public') || m.includes('protected') || m.includes('internal');
  const member = (n: N, d: TypeD, path: string): void => {
    const m = mods(n), iface = d.kind === 'interface', kind = iface ? 'member' : 'method';
    const nm = field(n, 'name');
    switch (n.t) {
      case 'method_declaration': {
        const name = tx(nm!), ps = params(field(n, 'parameters')), body = field(n, 'body');
        const first = field(n, 'parameters')?.c.find((x) => x.t === 'parameter');
        const self = !!first && mods(first).includes('this');
        const x = def(n, sy.add(`${path}.${name}`, kind, n, d.id, shown(m, iface), self ? ps.slice(1) : ps, body ?? n), name, d, ps, type(field(n, 'returns')), body ? [body] : []);
        if (self) x.ext = true;
        if (kid(n, 'explicit_interface_specifier')) x.over = true;
        d.defs.push(x);
        break;
      }
      case 'property_declaration': {
        const name = tx(nm!), acc = field(n, 'accessors')?.c.flatMap((a) => (field(a, 'body') ? [field(a, 'body')!] : [])) ?? [], v = field(n, 'value'), t = type(field(n, 'type'));
        const code = v?.t === 'arrow_expression_clause' ? [v] : acc;
        if (iface || code.length) {
          const x = def(n, sy.add(`${path}.${name}`, kind, n, d.id, shown(m, iface), undefined, n), name, d, [], t, code);
          x.prop = true;
          d.defs.push(x);
          if (v && v.t !== 'arrow_expression_clause') x.pre.push(typed(v, t));
        } else (d.fields.push({ n: name, t, ...(m.includes('static') ? { st: true } : {}) }), d.pre.push(...attrs(n), { k: 'type', t }), v && d.body.push({ k: 'ex', e: typed(v, t) }));
        break;
      }
      case 'field_declaration': case 'event_field_declaration':
        d.pre.push(...attrs(n));
        for (const v of declared(kid(n, 'variable_declaration')!)) (d.fields.push({ n: v.n[0]!, t: v.t, ...(m.includes('static') || m.includes('const') ? { st: true } : {}) }), v.t && d.pre.push({ k: 'type', t: v.t }), v.v && d.body.push({ k: 'ex', e: v.v }));
        break;
      case 'enum_member_declaration': { d.fields.push({ n: tx(nm!), t: { n: [d.n], p: 0 }, st: true }); const v = field(n, 'value'); if (v) d.body.push({ k: 'ex', e: ex(v) }); break; }
      case 'constructor_declaration': case 'destructor_declaration': case 'operator_declaration': case 'conversion_operator_declaration': case 'indexer_declaration': case 'event_declaration': {
        const ps = params(field(n, 'parameters')), init = kid(n, 'constructor_initializer'), al = init && kid(init, 'argument_list');
        const bodies = [...(field(n, 'body') ? [field(n, 'body')!] : []), ...(field(n, 'value') ? [field(n, 'value')!] : []), ...(field(n, 'accessors')?.c.flatMap((a) => (field(a, 'body') ? [field(a, 'body')!] : [])) ?? [])];
        const t = field(n, 'type');
        const x = def(n, d.id, n.t === 'indexer_declaration' ? 'this[]' : n.t === 'constructor_declaration' ? '.ctor' : '', d, ps, t && type(t), bodies);
        if (al) x.b.unshift({ k: 'ex', e: { k: 'seq', a: args(al) } });
        if (n.t === 'constructor_declaration' && !m.includes('static')) ctor(d, ps);
        if (n.t === 'event_declaration' && nm) d.fields.push({ n: tx(nm), t: type(t) });
        d.loose.push(x);
        break;
      }
      case 'preproc_if': case 'preproc_else': case 'preproc_elif': case 'declaration_list': case 'preproc_region': for (const x of n.c) member(x, d, path); break;
      default: if (TYPES.test(n.t)) declare(n, d, path, d.ns);
    }
  };
  const ctor = (d: TypeD, ps: Param[]): void => {
    const s = sy.list.find((x) => x.id === d.id)!, min = ps.filter((p) => !p.opt && !p.rest).length, max = ps.some((p) => p.rest) ? null : ps.length;
    s.params = s.params ? { min: Math.min(s.params.min, min), max: s.params.max === null || max === null ? null : Math.max(s.params.max, max) } : { min, max };
  };
  const declare = (n: N, outer: TypeD | undefined, path: string, ns: string): void => {
    const nm = field(n, 'name');
    if (!nm) return;
    const name = tx(nm), full = path ? `${path}.${name}` : name, m = mods(n);
    const kind = /^interface/.test(n.t) ? 'interface' : /^enum/.test(n.t) ? 'enum' : /^delegate/.test(n.t) ? 'delegate' : 'class';
    const id = sy.add(full, kind === 'class' ? 'class' : 'type', n, outer?.id ?? null, m.includes('public'));
    const d: TypeD = { id, n: name, file, ns, kind, outer, bases: (kid(n, 'base_list')?.c ?? []).filter((x) => x.t !== 'argument_list').map((x) => type(x.t === 'primary_constructor_base_type' ? (field(x, 'type') ?? x.c[0]) : x)), gens: gens(n), defs: [], fields: [], loose: [], pre: attrs(n), body: [], p: nm.s };
    u.types.push(d);
    const pl = kid(n, 'parameter_list') ?? field(n, 'parameters');
    if (kind === 'delegate') {
      const ps = params(pl);
      d.t = { n: ['*fn'], p: nm.s, a: [...ps.map((x) => x.t ?? { n: ['*any'], p: 0 }), type(field(n, 'type'))] };
      return;
    }
    if (pl) {
      // Birincil kurucu: değerler sınıfın her yerinde görünür.
      const ps = params(pl);
      for (const x of ps) (d.fields.push({ n: x.n, t: x.t }), x.t && d.pre.push({ k: 'type', t: x.t }));
      ctor(d, ps);
      d.pre.push(...pre.splice(0));
    }
    const al = kid(kid(n, 'base_list') ?? n, 'argument_list') ?? kid(kid(kid(n, 'base_list') ?? n, 'primary_constructor_base_type') ?? n, 'argument_list');
    if (al) d.body.push({ k: 'ex', e: { k: 'seq', a: args(al) } });
    for (const x of field(n, 'body')?.c ?? []) member(x, d, full);
  };

  let ns = '';
  const top: N[] = [];
  const walk = (list: N[], space: string): void => {
    for (const n of list) {
      if (n.t === 'using_directive') {
        sy.skip.push([n.s, n.e]);
        const as = field(n, 'name'), t = n.c.find((x) => x !== as), head = text.slice(n.s, t?.s ?? n.e);
        if (t) u.uses.push({ path: tx(t).replace(/\s|<.*>$/g, ''), as: as ? tx(as) : '', ...(/\bstatic\b/.test(head) ? { st: true } : {}), ...(/\bglobal\b/.test(head) ? { global: true } : {}), p: t.s });
      } else if (n.t === 'file_scoped_namespace_declaration') { space = ns = tx(field(n, 'name')!).replace(/\s/g, ''); sy.skip.push([n.s, field(n, 'name')!.e + 1]); walk(n.c.filter((x) => x.f !== 'name'), space); }
      else if (n.t === 'namespace_declaration') { const x = tx(field(n, 'name')!).replace(/\s/g, ''); walk(field(n, 'body')?.c ?? [], space ? `${space}.${x}` : x); }
      else if (TYPES.test(n.t)) declare(n, undefined, '', space);
      else if (n.t === 'global_statement') top.push(n);
      else if (/^preproc_(?:if|else|elif|region)/.test(n.t) || n.t === 'declaration_list') walk(n.c, space);
    }
  };
  walk(root.c, '');
  u.pkg = ns;
  if (top.length) {
    local = (x) => {
      const nm = tx(field(x, 'name')!), lp = params(field(x, 'parameters'));
      return { k: 'def', d: def(x, sy.add(nm, 'function', x, null, false, lp, field(x, 'body') ?? x), nm, undefined, lp, type(field(x, 'type')), [field(x, 'body')!].filter(Boolean)) };
    };
    u.body = top.flatMap((n) => n.c).flatMap(st);
    local = null;
  }
  return Object.assign(u, sy.finish());
}
