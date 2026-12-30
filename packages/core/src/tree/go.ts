import type { Def, Ex, Field, Param, St, T, TypeD, Unit } from './ir.ts';
import { field, kid, Symbols, type N, type Tree } from './parser.ts';

const BRANCH = /^(?:if_statement|for_statement|expression_case|type_case|communication_case)$/;

export function readGo(file: string, tree: Tree): Unit {
  const { text, root } = tree;
  const sy = new Symbols(tree, file, BRANCH);
  const tx = (n: N): string => text.slice(n.s, n.e);
  const upper = (s: string): boolean => /^\p{Lu}/u.test(s);
  const u: Unit = { file, lang: 'go', lines: sy.lines, lineAt: sy.lineAt, symbols: [], bodyHash: '', pkg: '', uses: [], types: [], defs: [], vals: [], body: [] };

  const type = (n: N): T => {
    const p = n.s;
    switch (n.t) {
      case 'type_identifier': case 'identifier': case 'package_identifier': return { n: [tx(n)], p };
      case 'qualified_type': return { n: [tx(n.c[0]!), tx(n.c[1]!)], p: n.c[1]!.s };
      case 'generic_type': { const t = type(field(n, 'type')!); return { ...t, a: (field(n, 'type_arguments')?.c ?? []).map(type) }; }
      case 'slice_type': case 'array_type': case 'implicit_length_array_type': case 'channel_type': { const e = field(n, 'element') ?? field(n, 'value') ?? n.c.at(-1); return { n: ['*list'], p, a: e ? [type(e)] : [] }; }
      case 'map_type': return { n: ['*map'], p, a: [type(field(n, 'key')!), type(field(n, 'value')!)] };
      case 'function_type': { const r = result(n); return { n: ['*fn'], p, a: [...params(field(n, 'parameters')).map((x) => x.t ?? { n: ['*any'], p }), r ?? { n: ['*ext'], p }] }; }
      case 'pointer_type': case 'parenthesized_type': case 'type_elem': case 'type_constraint': case 'negated_type': return n.c[0] ? type(n.c[0]) : { n: ['*any'], p };
      case 'interface_type': return { n: ['*any'], p };
      case 'struct_type': return { n: ['*ext'], p, a: (kid(n, 'field_declaration_list')?.c ?? []).flatMap((f) => { const t = field(f, 'type'); return t ? [type(t)] : []; }) };
      default: return { n: ['*ext'], p };
    }
  };
  const params = (n: N | undefined): Param[] =>
    (n?.c ?? []).flatMap((p): Param[] => {
      const t = field(p, 'type'), rest = p.t === 'variadic_parameter_declaration';
      const ty = t && type(t);
      const names = p.c.filter((x) => x.f === 'name').map(tx);
      return (names.length ? names : ['_']).map((x) => ({ n: x, t: rest && ty ? { n: ['*list'], p: ty.p, a: [ty] } : ty, ...(rest ? { rest } : {}) }));
    });
  const result = (n: N): T | undefined => {
    const r = field(n, 'result');
    if (!r) return undefined;
    if (r.t !== 'parameter_list') return type(r);
    const all = params(r).map((x) => x.t!);
    return all.length === 1 ? all[0] : { n: ['*tup'], p: r.s, a: all };
  };
  const gens = (n: N): { n: string; t?: T }[] => (field(n, 'type_parameters')?.c ?? []).flatMap((p) => { const t = field(p, 'type'); return p.c.filter((x) => x.f === 'name').map((x) => ({ n: tx(x), ...(t ? { t: type(t) } : {}) })); });

  const list = (n: N | undefined): Ex[] => (!n ? [] : n.t === 'expression_list' ? n.c.map(ex) : [ex(n)]);
  /** Tür gibi yazılmış işlev: `st.New[int](3)` */
  const named = (t: T): Ex => (t.n.length > 1 ? { k: 'mem', o: { k: 'id', n: t.n[0]!, p: t.p }, n: t.n[1]!, p: t.p, ...(t.a ? { a: t.a } : {}) } : { k: 'id', n: t.n[0]!, p: t.p, ...(t.a ? { a: t.a } : {}) });
  const literal = (n: N, t: T | null): Ex[] =>
    n.c.flatMap((x): Ex[] => {
      const val = (v: N | undefined, el: T | null): Ex[] => {
        const i = v?.t === 'literal_element' ? v.c[0] : v;
        return !i ? [] : i.t === 'literal_value' ? [{ k: 'new', t: el, a: [], c: null, i: literal(i, el), p: i.s }] : [ex(i)];
      };
      const el = t?.n[0] === '*list' ? (t.a?.[0] ?? null) : t?.n[0] === '*map' ? (t.a?.[1] ?? null) : null;
      if (x.t !== 'keyed_element') return val(x, el);
      const key = field(x, 'key'), plain = key?.c[0]?.t === 'identifier' && t?.n[0] !== '*map' && t?.n[0] !== '*list';
      return [...(plain ? [] : val(key, t?.n[0] === '*map' ? (t.a?.[0] ?? null) : null)), ...val(field(x, 'value'), el)];
    });
  const ex = (n: N): Ex => {
    const p = n.s;
    switch (n.t) {
      case 'identifier': case 'package_identifier': case 'field_identifier': return { k: 'id', n: tx(n), p };
      case 'type_identifier': case 'qualified_type': return named(type(n));
      case 'selector_expression': { const f = field(n, 'field')!; return { k: 'mem', o: ex(field(n, 'operand')!), n: tx(f), p: f.s }; }
      case 'call_expression': {
        const f = field(n, 'function')!, args = field(n, 'arguments')?.c ?? [];
        const targs = field(n, 'type_arguments')?.c.map(type);
        let fn = ex(f);
        if (targs && (fn.k === 'id' || fn.k === 'mem')) fn = { ...fn, a: targs };
        const name = f.t === 'identifier' ? tx(f) : '';
        // new(T) ve make(T) tür alır.
        if ((name === 'new' || name === 'make') && args[0]) return { k: 'new', t: type(args[0]), a: args.slice(1).map(ex), c: null, i: [], p };
        if (name === 'append') return { k: 'or', a: [...args.slice(0, 1).map(ex)], x: { k: 'seq', a: args.slice(1).map(ex) } };
        const multi = args.length === 1 && args[0]!.t === 'call_expression';
        return { k: 'call', f: fn, a: args.map(ex), c: multi || args.some((a) => a.t === 'variadic_argument') ? null : args.length, p };
      }
      case 'type_conversion_expression': {
        const t = type(field(n, 'type')!), o = field(n, 'operand')!;
        return t.n[0]!.startsWith('*') ? { k: 'cast', t, o: ex(o) } : { k: 'call', f: named(t), a: [ex(o)], c: 1, p };
      }
      case 'type_instantiation_expression': return named(type({ ...n, t: 'generic_type' }));
      case 'composite_literal': { const t = type(field(n, 'type')!); return { k: 'new', t, a: [], c: null, i: literal(field(n, 'body')!, t), p }; }
      case 'func_literal': return { k: 'fn', ps: params(field(n, 'parameters')), b: [...block(field(n, 'body'))] };
      case 'unary_expression': { const o = ex(field(n, 'operand')!); return text[n.s] === '<' ? { k: 'at', o, i: [] } : /[&*]/.test(text[n.s]!) ? o : { k: 'seq', a: [o] }; }
      case 'index_expression': return { k: 'at', o: ex(field(n, 'operand')!), i: [ex(field(n, 'index')!)] };
      case 'slice_expression': return { k: 'or', a: [ex(field(n, 'operand')!)], x: { k: 'seq', a: n.c.filter((x) => x.f !== 'operand').map(ex) } };
      case 'type_assertion_expression': return { k: 'cast', t: type(field(n, 'type')!), o: ex(field(n, 'operand')!) };
      case 'parenthesized_expression': case 'variadic_argument': return n.c[0] ? ex(n.c[0]) : { k: 'lit' };
      case 'slice_type': case 'map_type': case 'array_type': case 'channel_type': case 'pointer_type': case 'function_type': case 'interface_type': case 'struct_type': case 'generic_type': return { k: 'type', t: type(n) };
      default: return n.c.length && !/literal/.test(n.t) ? { k: 'seq', a: n.c.map(ex) } : { k: 'lit' };
    }
  };
  const bind = (names: string[], rhs: Ex[], t?: T): St[] => {
    if (rhs.length === names.length) return names.map((x, i) => ({ k: 'let', n: [x], t, v: rhs[i]!, how: 'is' }));
    if (!rhs.length) return names.map((x) => ({ k: 'let', n: [x], t, how: 'is' }));
    return [{ k: 'let', n: names, t, v: rhs[0]!, how: 'tuple' }];
  };
  const block = (n: N | undefined): St[] => (n?.c ?? []).flatMap(st);
  const names = (n: N): string[] => n.c.filter((x) => x.f === 'name').map(tx);
  const st = (n: N): St[] => {
    switch (n.t) {
      case 'statement_list': return block(n);
      case 'block': return [{ k: 'blk', b: block(n) }];
      case 'short_var_declaration': return bind((field(n, 'left')?.c ?? []).map(tx), list(field(n, 'right')));
      case 'var_declaration': case 'const_declaration': return n.c.flatMap((s) => (s.t === 'var_spec_list' ? s.c : [s])).flatMap((s) => { const t = field(s, 'type'); return bind(names(s), list(field(s, 'value')), t && type(t)); });
      case 'type_declaration': return n.c.flatMap((s): St[] => { const x = field(s, 'name'); return x ? [{ k: 'let', n: [tx(x)], how: 'is', t: { n: ['*ext'], p: x.s } }] : []; });
      case 'assignment_statement': return [...list(field(n, 'left')), ...list(field(n, 'right'))].map((e) => ({ k: 'ex', e }));
      case 'return_statement': { const a = list(n.c[0]); return a.length ? [{ k: 'ret', e: a.length > 1 ? { k: 'tup', a } : a[0]! }] : []; }
      case 'range_clause': { const l = field(n, 'left'), v = ex(field(n, 'right')!); return l && /:=/.test(text.slice(l.e, field(n, 'right')!.s)) ? [{ k: 'let', n: l.c.map(tx), v, how: 'range' }] : [{ k: 'ex', e: v }]; }
      case 'for_statement': case 'if_statement': case 'expression_switch_statement': case 'select_statement': case 'expression_case': case 'default_case': case 'communication_case': return [{ k: 'blk', b: n.c.flatMap(st) }];
      case 'receive_statement': { const l = field(n, 'left'), v = ex(field(n, 'right')!); return l ? bind(l.c.map(tx), [v]) : [{ k: 'ex', e: v }]; }
      case 'type_switch_statement': {
        const alias = field(n, 'alias')?.c[0], v = ex(field(n, 'value')!);
        const out: St[] = n.c.filter((x) => x.f === 'initializer').flatMap(st);
        out.push({ k: 'ex', e: v });
        for (const c of n.c.filter((x) => x.t === 'type_case' || x.t === 'default_case')) {
          const ts = c.c.filter((x) => x.f === 'type').map(type);
          out.push({ k: 'blk', b: [...ts.map((t): St => ({ k: 'ex', e: { k: 'type', t } })), ...(alias ? [{ k: 'let', n: [tx(alias)], how: 'is', ...(ts.length === 1 && !(ts[0]!.n[0] === 'nil') ? { t: ts[0]! } : { v }) } as St] : []), ...c.c.filter((x) => x.f !== 'type').flatMap(st)] });
        }
        return [{ k: 'blk', b: out }];
      }
      case 'expression_list': return n.c.map((x) => ({ k: 'ex', e: ex(x) }));
      case 'labeled_statement': return n.c.filter((x) => x.f !== 'label').flatMap(st);
      case 'for_clause': case 'go_statement': case 'defer_statement': case 'expression_statement': case 'inc_statement': case 'dec_statement': case 'send_statement': return n.c.flatMap(st);
      case 'break_statement': case 'continue_statement': case 'goto_statement': case 'fallthrough_statement': case 'empty_statement': case 'label_name': return [];
      default: return [{ k: 'ex', e: ex(n) }];
    }
  };

  const typeOf = new Map<string, TypeD>();
  for (const n of root.c) {
    if (n.t !== 'type_declaration') continue;
    for (const s of n.c) {
      const name = field(s, 'name'), t = field(s, 'type');
      if (!name || !t) continue;
      const nm = tx(name), at = n.c.length === 1 ? n : s;
      const kind = t.t === 'struct_type' ? 'class' : t.t === 'interface_type' ? 'interface' : 'alias';
      const id = sy.add(nm, kind === 'class' ? 'class' : 'type', at, null, upper(nm));
      const d: TypeD = { id, n: nm, file, ns: '', kind, bases: [], gens: gens(s), defs: [], fields: [], loose: [], pre: [], body: [], p: name.s };
      if (kind === 'class')
        for (const f of kid(t, 'field_declaration_list')?.c ?? []) {
          const ft = field(f, 'type'), ns = names(f);
          if (!ft) continue;
          const y = type(ft);
          if (!ns.length) (d.bases.push(y), d.fields.push({ n: y.n.at(-1)!, t: y }));
          else for (const x of ns) d.fields.push({ n: x, t: y } as Field);
        }
      else if (kind === 'interface')
        for (const m of t.c) {
          if (m.t !== 'method_elem') { if (m.t === 'type_elem' && m.c.length === 1) d.bases.push(type(m)); continue; }
          const mn = tx(field(m, 'name')!), ps = params(field(m, 'parameters'));
          d.defs.push({ id: sy.add(`${nm}.${mn}`, 'member', m, id, upper(mn), ps), n: mn, file, own: d, ps, r: result(m), b: [], pre: [] });
        }
      else d.t = type(t);
      u.types.push(d);
      typeOf.set(nm, d);
    }
  }
  for (const n of root.c) {
    if (n.t === 'package_clause') (u.pkg = tx(n.c[0]!), sy.skip.push([n.s, n.e]));
    else if (n.t === 'import_declaration') {
      sy.skip.push([n.s, n.e]);
      for (const s of n.c.flatMap((x) => (x.t === 'import_spec_list' ? x.c : [x]))) {
        const pathNode = field(s, 'path'), as = field(s, 'name');
        if (!pathNode) continue;
        const path = tx(pathNode).slice(1, -1);
        u.uses.push({ path, as: as ? tx(as) : '', p: s.s, ...(as?.t === 'dot' ? { star: true } : {}) });
      }
    } else if (n.t === 'function_declaration') {
      const nm = tx(field(n, 'name')!), ps = params(field(n, 'parameters')), body = field(n, 'body');
      u.defs.push({ id: sy.add(nm, 'function', n, null, upper(nm), ps, body ?? n), n: nm, file, ps, r: result(n), b: block(body), gens: gens(n), pre: [] });
    } else if (n.t === 'method_declaration') {
      const rc = field(n, 'receiver')?.c[0], rt = rc && field(rc, 'type'), t = rt && type(rt), rn = rc && field(rc, 'name');
      const nm = tx(field(n, 'name')!), ps = params(field(n, 'parameters')), body = field(n, 'body'), own = t && typeOf.get(t.n[0]!);
      const d: Def = { id: sy.add(t ? `${t.n[0]}.${nm}` : nm, 'method', n, own?.id ?? null, upper(nm), ps, body ?? n), n: nm, file, ps, r: result(n), b: block(body), pre: [], recv: t?.n[0], self: rn && tx(rn), gens: t?.a?.map((x) => ({ n: x.n[0]! })) };
      // Türü başka dosyada olan yöntemler, dünya kurulurken türe bağlanır.
      u.defs.push(d);
    } else if (n.t === 'var_declaration' || n.t === 'const_declaration') {
      const specs = n.c.flatMap((s) => (s.t === 'var_spec_list' ? s.c : [s]));
      for (const s of specs) {
        const ns = names(s), t = field(s, 'type'), vs = list(field(s, 'value')), at = specs.length === 1 ? n : s;
        if (ns.every((x) => x === '_')) { u.body.push(...bind(ns, vs, t && type(t))); continue; }
        ns.forEach((x, i) => {
          if (x === '_') return;
          const one = vs.length === ns.length;
          u.vals.push({ id: sy.add(x, 'variable', at, null, upper(x)), n: x, t: t && type(t), v: one ? vs[i] : vs[0], how: one ? 'is' : 'tuple', i });
        });
      }
    }
  }
  return Object.assign(u, sy.finish());
}
