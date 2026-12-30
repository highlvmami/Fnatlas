import { createHash } from 'node:crypto';
import path from 'node:path';
import type { Ast, AstNode, Compiler, Decl, Kinds } from './compiler.ts';
import { facts, type Link } from './facts.ts';
import { shortName } from './names.ts';
import type { Edge, EdgeKind, FileResult, Reason, SymbolKind, SymbolNode } from './model.ts';

interface Range {
  start: number;
  end: number;
}
interface Sym extends SymbolNode {
  ranges: Range[];
  hasBody: boolean;
}
interface Candidate {
  node: AstNode;
  from: string;
  use: 'call' | 'ref' | 'type' | 'extends' | 'key';
  /** Çağrıda verilen değer sayısı; bilinmiyorsa yok. */
  args?: number;
}
/** Bir dosyanın derleyiciye sormadan, yalnızca sözdiziminden çıkanları. */
export interface Outline {
  file: string;
  lines: number;
  symbols: Sym[];
  bodyHash: string;
  /** Tanım düğümü ("başlangıç:bitiş") → sembol. */
  byRange: Map<string, string>;
  candidates: Candidate[];
  props: [string, string][];
  imports: { node: AstNode; spec: string; line: number; typeOnly?: boolean; reexport?: boolean }[];
  /** import(`./x/${ad}.js`) kalıpları */
  globs: { pattern: RegExp; line: number }[];
  lineAt: (pos: number) => number;
}

const GROUP_CALLS = /^(?:describe|suite|context)(?:\.\w+)?$/;

/** Türü bilinmeyen `x.ad()` çağrılarında ada bakarak eşleştirilmeyecek kadar yaygın adlar. */
const COMMON = new Set([
  ...[Array, String, Number, Promise, Map, Set, WeakMap, Date, RegExp, Function, Object, Symbol, ArrayBuffer, Uint8Array].flatMap((c) => [...Object.getOwnPropertyNames(c.prototype), ...Object.getOwnPropertyNames(c)]),
  ...Object.getOwnPropertyNames(Math), ...Object.getOwnPropertyNames(JSON),
  ...('get set post put delete patch head options use all run exec execute prepare query json send status end on once off emit listen close open append appendChild prepend remove removeChild click focus blur select add ' +
    'next return throw write read log info warn error debug trace then catch finally abort start stop pause play reset submit clear destroy dispose init update toggle contains matches closest querySelector querySelectorAll ' +
    'addEventListener removeEventListener dispatchEvent preventDefault stopPropagation setAttribute getAttribute removeAttribute hasAttribute before after insertBefore cloneNode text blob redirect header cookie type sort ' +
    'transaction first last connect disconnect commit rollback save restore fill stroke rect arc parse stringify pipe').split(' '),
]);

export function outline(file: string, { root, text, markup }: Ast, K: Kinds): Outline {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineAt = (pos: number): number => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const begin = (n: AstNode): number => n.getStart(root);
  const symbols: Sym[] = [];
  const byName = new Map<string, Sym>();
  const byRange = new Map<string, string>();
  const candidates: Candidate[] = [];
  const imports: Outline['imports'] = [];
  const globs: Outline['globs'] = [];
  const literals: Range[] = [];
  /** Özellik adı → sembol; `{ ad: başka }` yazımında başka'nın adı sonradan çözülür. */
  const props: [name: string, target: string, isId: boolean][] = [];
  const isFn = (n: AstNode | undefined): boolean => !!n && (n.kind === K.ArrowFunction || n.kind === K.FunctionExpression);
  const bare = (n: AstNode | undefined): AstNode | undefined => {
    while (n && (n.kind === K.ParenthesizedExpression || n.kind === K.AsExpression || n.kind === K.SatisfiesExpression || n.kind === K.NonNullExpression)) n = n.expression as AstNode;
    return n;
  };
  const keyText = (n: AstNode | undefined): string | null =>
    !n ? null : n.kind === K.Identifier || n.kind === K.PrivateIdentifier || n.kind === K.StringLiteral || n.kind === K.NumericLiteral || n.kind === K.NoSubstitutionTemplateLiteral ? String(n.text) : null;

  const declare = (name: string, kind: SymbolKind, node: AstNode, parent: Sym | null, keys: AstNode[], hasBody = true): Sym => {
    const full = parent ? `${parent.name}.${name}` : name;
    const range = { start: begin(node), end: node.end };
    let sym = byName.get(full);
    // Aşırı yükleme, arayüz birleştirme ve get/set çiftleri tek semboldür.
    const merge = sym && sym.kind === kind && (kind === 'type' || kind === 'member' || !sym.hasBody || node.kind === K.SetAccessor || node.kind === K.GetAccessor);
    if (!sym || !merge) {
      let id = `${file}#${full}`;
      for (let n = 2; symbols.some((s) => s.id === id); n++) id = `${file}#${full}~${n}`;
      sym = { id, file, name: full, kind, line: lineAt(range.start), endLine: lineAt(range.end), parent: parent?.id ?? null, hash: '', ranges: [], hasBody };
      symbols.push(sym);
      byName.set(full, sym);
    } else {
      sym.hasBody ||= hasBody;
      sym.endLine = Math.max(sym.endLine, lineAt(range.end));
    }
    sym.ranges.push(range);
    for (const k of keys) byRange.set(`${k.pos}:${k.end}`, sym.id);
    return sym;
  };

  const exportedNames = new Set<string>();
  const hasExport = (n: AstNode | undefined): boolean => ((n?.modifiers ?? []) as AstNode[]).some((m) => m.kind === K.ExportKeyword);
  /** Fonksiyonun kabul ettiği değer sayısını sembole yazar. Aşırı yüklemelerde en geniş aralık geçerlidir. */
  const sign = (s: Sym, fn: AstNode | undefined): void => {
    if (!fn?.parameters) return;
    let min = 0, max: number | null = 0;
    (fn.parameters as AstNode[]).filter((p) => !(p.name.kind === K.Identifier && p.name.text === 'this')).forEach((p, i) => {
      if (p.dotDotDotToken) max = null;
      else {
        if (max !== null) max = i + 1;
        if (!p.questionToken && !p.initializer) min = i + 1;
      }
    });
    if (fn.body && fn.kind !== K.ArrowFunction && /\barguments\b/.test(text.slice(fn.body.pos, fn.body.end))) (min = 0), (max = null);
    s.params = s.params ? { min: Math.min(s.params.min, min), max: s.params.max === null || max === null ? null : Math.max(s.params.max, max) } : { min, max };
  };
  const BRANCH = new Set<number>([K.IfStatement, K.ForStatement, K.ForInStatement, K.ForOfStatement, K.WhileStatement, K.DoStatement, K.CaseClause, K.CatchClause, K.ConditionalExpression]);
  const LOGICAL = new Set<number>([K.AmpersandAmpersandToken, K.BarBarToken, K.QuestionQuestionToken]);
  const branches = new Map<string, number>();

  type Ctx = { sym: Sym | null; type: boolean };
  const id = (c: Ctx): string => c.sym?.id ?? file;
  const children = (n: AstNode, c: Ctx): void => {
    n.forEachChild((k) => {
      visit(k, c);
      return undefined;
    });
  };
  const push = (node: AstNode, c: Ctx, use: Candidate['use'], args?: AstNode[]): void => {
    const known = args && !args.some((a) => a.kind === K.SpreadElement);
    candidates.push({ node, from: id(c), use: use !== 'extends' && c.type ? 'type' : use, ...(known ? { args: args.length } : {}) });
  };

  /** Kendi kutusu olmayan ya da başka yerde tanımlı fonksiyonların özellik adları. */
  const noteProp = (p: AstNode, c: Ctx): void => {
    const name = keyText(p.name);
    if (name === null) return;
    const v = p.kind === K.ShorthandPropertyAssignment ? p.name : p.kind === K.PropertyAssignment ? bare(p.initializer) : p;
    if (isFn(v) || p.kind === K.MethodDeclaration) props.push([name, id(c), true]);
    else if (v?.kind === K.Identifier) props.push([name, String(v.text), false]);
  };

  /** Nesne yazımındaki fonksiyonları `sahip.ad` olarak kaydeder. */
  const objectMembers = (obj: AstNode, owner: Sym | null, c: Ctx): void => {
    for (const p of obj.properties as AstNode[]) {
      const name = keyText(p.name);
      if (name !== null && (p.kind === K.MethodDeclaration || p.kind === K.GetAccessor || p.kind === K.SetAccessor)) {
        const s = declare(name, 'function', p, owner, [p]);
        if (p.kind === K.MethodDeclaration) sign(s, p);
        props.push([name, s.id, true]);
        children(p, { sym: s, type: false });
      } else if (name !== null && p.kind === K.PropertyAssignment) {
        const v = bare(p.initializer);
        if (isFn(v)) {
          const s = declare(name, 'function', p, owner, [p, v!]);
          sign(s, v);
          props.push([name, s.id, true]);
          children(v!, { sym: s, type: false });
        } else if (v?.kind === K.ObjectLiteralExpression) {
          const inner = { name: owner ? `${owner.name}.${name}` : name, id: owner?.id ?? null } as Sym;
          objectMembers(v, inner.id ? { ...owner!, name: inner.name } : inner, c);
        } else {
          noteProp(p, c);
          visit(p.initializer as AstNode, c);
        }
      } else {
        noteProp(p, c);
        children(p, c);
      }
    }
  };
  const value = (v: AstNode | undefined, sym: Sym | null, c: Ctx): void => {
    const b = bare(v);
    if (!b) return;
    if (isFn(b)) children(b, c);
    else if (b.kind === K.ObjectLiteralExpression) objectMembers(b, sym, c);
    else visit(v!, c);
  };

  /** `exports.ad = …` / `module.exports.ad = …` → ad; `module.exports = …` → ''. */
  const exported = (left: AstNode): string | null => {
    const src = text.slice(begin(left), left.end).replace(/\s/g, '');
    if (src === 'module.exports') return '';
    return /^(?:module\.)?exports\.([\w$]+)$/.exec(src)?.[1] ?? null;
  };

  /** `extends a.B` / `implements C<T>` içindeki ad. Derleyici sürümleri bunu farklı düğümlerle verir. */
  const heritageName = (t: AstNode): AstNode | undefined => {
    const e = (t.expression ?? t.typeName ?? t) as AstNode;
    if (e.kind === K.Identifier) return e;
    return e.kind === K.PropertyAccessExpression ? e.name : e.kind === K.QualifiedName ? e.right : undefined;
  };

  const visitClass = (n: AstNode, s: Sym): void => {
    const c: Ctx = { sym: s, type: false };
    for (const h of (n.heritageClauses ?? []) as AstNode[])
      for (const t of h.types as AstNode[]) {
        const name = heritageName(t);
        if (name) push(name, c, 'extends');
        else if (t.expression) visit(t.expression, c);
        for (const a of (t.typeArguments ?? []) as AstNode[]) visit(a, { sym: s, type: true });
      }
    for (const t of (n.typeParameters ?? []) as AstNode[]) visit(t, { sym: s, type: true });
    for (const m of (n.modifiers ?? []) as AstNode[]) visit(m, c);
    for (const m of n.members as AstNode[]) {
      const name = keyText(m.name);
      const fnProp = m.kind === K.PropertyDeclaration && isFn(bare(m.initializer));
      if (name !== null && (m.kind === K.MethodDeclaration || m.kind === K.GetAccessor || m.kind === K.SetAccessor || fnProp)) {
        const ms = declare(name, 'method', m, s, [m], m.kind !== K.MethodDeclaration || !!m.body);
        if (m.kind === K.MethodDeclaration || fnProp) sign(ms, fnProp ? bare(m.initializer) : m);
        if (m.name.kind !== K.PrivateIdentifier) props.push([name, ms.id, true]);
        children(m, { sym: ms, type: false });
      } else {
        if (m.kind === K.Constructor) sign(s, m);
        children(m, c);
      }
    }
  };

  const visit = (n: AstNode, c: Ctx): void => {
    if (c.sym && (BRANCH.has(n.kind) || (n.kind === K.BinaryExpression && LOGICAL.has(n.operatorToken.kind)))) branches.set(c.sym.id, (branches.get(c.sym.id) ?? 0) + 1);
    switch (n.kind) {
      case K.StringLiteral: case K.NoSubstitutionTemplateLiteral: case K.RegularExpressionLiteral:
      case K.TemplateHead: case K.TemplateMiddle: case K.TemplateTail: case K.JsxText:
        literals.push({ start: n.kind === K.JsxText ? n.pos : begin(n), end: n.end });
        return;
      case K.Identifier: case K.PrivateIdentifier:
        push(n, c, 'ref');
        return;
      case K.ImportDeclaration: case K.ExportDeclaration: {
        const m = n.moduleSpecifier as AstNode | undefined;
        if (!m) for (const e of (n.exportClause?.elements ?? []) as AstNode[]) exportedNames.add(String((e.propertyName ?? e.name).text));
        if (m) {
          const typeOnly = /^(?:import|export)\s+type\b(?!\s*(?:,|from\b))/.test(text.slice(begin(n), begin(n) + 40));
          imports.push({ node: m, spec: String(m.text), line: lineAt(begin(n)), typeOnly, reexport: n.kind === K.ExportDeclaration });
          literals.push({ start: begin(m), end: m.end });
        }
        return;
      }
      case K.ImportEqualsDeclaration: {
        const m = n.moduleReference?.expression as AstNode | undefined;
        if (m) imports.push({ node: m, spec: String(m.text), line: lineAt(begin(n)) });
        return;
      }
      case K.FunctionDeclaration: {
        const s = declare(n.name ? String(n.name.text) : 'default', 'function', n, c.sym, [n], !!n.body);
        s.exported ||= hasExport(n);
        sign(s, n);
        n.forEachChild((k) => (k === n.name ? undefined : (visit(k, { sym: s, type: false }), undefined)));
        return;
      }
      case K.ClassDeclaration: {
        const s = declare(n.name ? String(n.name.text) : 'default', 'class', n, c.sym, [n]);
        s.exported ||= hasExport(n);
        visitClass(n, s);
        return;
      }
      case K.ClassExpression:
        if (c.sym?.ranges.length && byRange.get(`${n.pos}:${n.end}`) === c.sym.id) visitClass(n, c.sym);
        else children(n, c);
        return;
      case K.InterfaceDeclaration: case K.TypeAliasDeclaration: case K.EnumDeclaration: {
        const s = declare(String(n.name.text), 'type', n, c.sym, [n]);
        s.exported ||= hasExport(n);
        const inner: Ctx = { sym: s, type: n.kind !== K.EnumDeclaration };
        for (const h of (n.heritageClauses ?? []) as AstNode[]) for (const t of h.types as AstNode[]) {
          const name = heritageName(t);
          if (name) push(name, inner, 'extends');
          for (const a of (t.typeArguments ?? []) as AstNode[]) visit(a, inner);
        }
        for (const t of (n.typeParameters ?? []) as AstNode[]) visit(t, inner);
        const members = (n.kind === K.TypeAliasDeclaration ? (n.type.kind === K.TypeLiteral ? n.type.members : null) : n.members) as AstNode[] | null;
        if (!members) visit(n.type, inner);
        else
          for (const m of members) {
            const name = keyText(m.name);
            const callable = m.kind === K.MethodSignature || (m.kind === K.PropertySignature && m.type?.kind === K.FunctionType);
            const ms = name !== null && callable ? declare(name, 'member', m, s, [m]) : null;
            m.forEachChild((k) => (k === m.name ? undefined : (visit(k, ms ? { sym: ms, type: true } : inner), undefined)));
          }
        return;
      }
      case K.ModuleDeclaration: {
        const name = keyText(n.name) ?? 'global';
        const s = declare(name, 'variable', n, c.sym, [n]);
        if (n.body) visit(n.body, { sym: s, type: false });
        return;
      }
      case K.VariableDeclaration: {
        const v = bare(n.initializer);
        const name = n.name.kind === K.Identifier ? String(n.name.text) : null;
        const cls = v?.kind === K.ClassExpression;
        // Fonksiyon içindeki sıradan değişkenler ayrı kutu olmaz.
        const top = topLevel(n);
        if (name !== null && (isFn(v) || cls || top)) {
          const s = declare(name, isFn(v) ? 'function' : cls ? 'class' : 'variable', n, c.sym, v && (isFn(v) || cls) ? [n, v] : [n]);
          s.exported ||= hasExport(n.parent?.parent);
          if (isFn(v)) sign(s, v);
          const inner: Ctx = { sym: s, type: false };
          if (n.type) visit(n.type, { sym: s, type: true });
          value(n.initializer, s, inner);
        } else {
          if (name === null) visit(n.name, c);
          if (n.type) visit(n.type, { ...c, type: true });
          if (n.initializer) visit(n.initializer, c);
        }
        return;
      }
      case K.BinaryExpression: {
        const isAssign = n.operatorToken.kind === K.EqualsToken;
        const name = isAssign && n.parent.kind === K.ExpressionStatement ? exported(n.left) : null;
        if (name === null) {
          // x.ad = () => … ve x.ad = fonksiyon
          if (isAssign && n.left.kind === K.PropertyAccessExpression) {
            const v = bare(n.right);
            if (isFn(v)) props.push([String(n.left.name.text), id(c), true]);
            else if (v?.kind === K.Identifier) props.push([String(n.left.name.text), String(v.text), false]);
          }
          break;
        }
        const v = bare(n.right);
        if (name === '') {
          if (isFn(v) || v?.kind === K.ClassExpression) {
            const s = declare('default', isFn(v) ? 'function' : 'class', n, c.sym, [n, v!]);
            s.exported = true;
            if (isFn(v)) sign(s, v);
            value(n.right, s, { sym: s, type: false });
          } else {
            if (v?.kind === K.Identifier) exportedNames.add(String(v.text));
            if (v?.kind === K.ObjectLiteralExpression) for (const p of v.properties as AstNode[]) {
              const x = p.kind === K.ShorthandPropertyAssignment ? p.name : bare(p.initializer);
              if (x?.kind === K.Identifier) exportedNames.add(String(x.text));
              else if (keyText(p.name) !== null) exportedNames.add(keyText(p.name)!);
            }
            value(n.right, c.sym, c);
          }
        } else if (v?.kind === K.Identifier) (exportedNames.add(String(v.text)), visit(v, c)); // exports.x = x: asıl tanım x'tir
        else {
          const s = declare(name, isFn(v) ? 'function' : v?.kind === K.ClassExpression ? 'class' : 'variable', n, c.sym, [n, v!]);
          s.exported = true;
          if (isFn(v)) sign(s, v);
          value(n.right, s, { sym: s, type: false });
        }
        return;
      }
      case K.ExportAssignment: {
        const v = bare(n.expression);
        if (v?.kind === K.Identifier) {
          exportedNames.add(String(v.text)); // export default x: yeni bir şey tanımlamaz
          return;
        }
        const s = declare('default', isFn(v) ? 'function' : v?.kind === K.ClassExpression ? 'class' : 'variable', n, null, [n, v!]);
        s.exported = true;
        if (isFn(v)) sign(s, v);
        value(n.expression, s, { sym: s, type: false });
        return;
      }
      case K.ReturnStatement: case K.ArrowFunction: {
        const v = bare(n.kind === K.ReturnStatement ? n.expression : n.body);
        if (c.sym && v?.kind === K.ObjectLiteralExpression && (n.kind === K.ReturnStatement ? ownerFn(n) : byRange.get(`${n.pos}:${n.end}`)) === c.sym.id) {
          objectMembers(v, c.sym, c);
          return;
        }
        break;
      }
      case K.CallExpression: case K.NewExpression: {
        const callee = bare(n.expression)!;
        const args = (n.arguments ?? []) as AstNode[];
        if (callee.kind === K.ImportKeyword) {
          const a = args[0];
          if (a && (a.kind === K.StringLiteral || a.kind === K.NoSubstitutionTemplateLiteral)) imports.push({ node: a, spec: String(a.text), line: lineAt(begin(n)) });
          else if (a?.kind === K.TemplateExpression && String(a.head.text).startsWith('.')) {
            const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const base = path.posix.join(path.posix.dirname(file), String(a.head.text).replace(/[^/]*$/, ''), '/').replace(/^\.\//, '');
            const tail = /[^/]*$/.exec(String(a.head.text))![0];
            const rest = (a.templateSpans as AstNode[]).map((s) => '[^/]+' + esc(String(s.literal.text))).join('');
            globs.push({ pattern: new RegExp('^' + esc(base) + esc(tail) + rest + '$'), line: lineAt(begin(n)) });
          }
        } else if (callee.kind === K.Identifier && callee.text === 'require' && args[0]?.kind === K.StringLiteral) {
          imports.push({ node: args[0], spec: String(args[0].text), line: lineAt(begin(n)) });
          literals.push({ start: begin(args[0]), end: args[0].end });
          return;
        }
        if (callee.kind === K.Identifier) push(callee, c, 'call', args);
        else if (callee.kind === K.PropertyAccessExpression) {
          push(callee.name, c, 'call', args);
          visit(callee.expression, c);
        } else if (callee.kind !== K.SuperKeyword && callee.kind !== K.ImportKeyword) visit(n.expression, c);
        for (const t of (n.typeArguments ?? []) as AstNode[]) visit(t, { ...c, type: true });
        // Üst düzeydeki geri çağırmalar (rota, olay, test) kendi kutusunu alır.
        const label = args.some((a) => isFn(bare(a))) && (!c.sym || (c.sym.kind === 'callback' && GROUP_CALLS.test(c.sym.name.split('(')[0]!))) ? callLabel(callee, args) : null;
        let cb: Sym | null = null;
        for (const a of args) {
          const f = bare(a);
          if (label && isFn(f)) {
            cb ??= declare(label, 'callback', n, c.sym, []);
            byRange.set(`${f!.pos}:${f!.end}`, cb.id);
            cb.ranges = cb.ranges.filter((r) => r.start !== begin(n) || r.end !== n.end).concat({ start: begin(f!), end: f!.end });
            children(f!, { sym: cb, type: false });
          } else visit(a, c);
        }
        return;
      }
      case K.PropertyAccessExpression:
        visit(n.expression, c);
        push(n.name, c, 'ref');
        return;
      case K.ElementAccessExpression: {
        const k = n.argumentExpression as AstNode;
        visit(n.expression, c);
        if (k?.kind === K.StringLiteral) {
          push(k, c, 'ref');
          literals.push({ start: begin(k), end: k.end });
        } else {
          const o = bare(n.expression)!;
          if (o.kind === K.Identifier || o.kind === K.PropertyAccessExpression) push(o.kind === K.Identifier ? o : o.name, c, 'key');
          if (k) visit(k, c);
        }
        return;
      }
      case K.PropertyAssignment:
        noteProp(n, c);
        if (n.name.kind === K.ComputedPropertyName) visit(n.name, c);
        else if (n.name.kind === K.StringLiteral) literals.push({ start: begin(n.name), end: n.name.end });
        visit(n.initializer, c);
        return;
      case K.ShorthandPropertyAssignment:
        noteProp(n, c);
        break;
      case K.MethodDeclaration: case K.GetAccessor: case K.SetAccessor: case K.PropertyDeclaration: case K.PropertySignature: case K.MethodSignature:
      case K.Parameter: case K.EnumMember: case K.JsxAttribute: case K.TypeParameter: case K.NamedTupleMember:
        if (n.kind === K.MethodDeclaration) noteProp(n, c);
        n.forEachChild((k) => (k === n.name && (k.kind === K.Identifier || k.kind === K.PrivateIdentifier) ? undefined : (visit(k, k === n.type || n.kind === K.TypeParameter ? { ...c, type: true } : c), undefined)));
        return;
      case K.BindingElement:
        if (!n.name) return; // [, b] içindeki boşluk
        if (n.name.kind !== K.Identifier) visit(n.name, c);
        if (n.initializer) visit(n.initializer, c);
        return;
      case K.TypeReference: case K.TypeQuery: case K.TypeLiteral: case K.FunctionType: case K.TypePredicate: case K.ExpressionWithTypeArguments:
        children(n, { ...c, type: true });
        return;
      case K.JsxOpeningElement: case K.JsxSelfClosingElement: {
        const t = n.tagName as AstNode;
        if (t.kind === K.Identifier) {
          if (!/^[a-z]/.test(String(t.text))) push(t, c, 'call');
        } else visit(t, c);
        for (const a of (n.typeArguments ?? []) as AstNode[]) visit(a, { ...c, type: true });
        visit(n.attributes, c);
        return;
      }
      case K.JsxClosingElement: case K.LabeledStatement: case K.BreakStatement: case K.ContinueStatement:
        if (n.kind === K.LabeledStatement) visit(n.statement, c);
        return;
    }
    children(n, c);
  };

  const topLevel = (n: AstNode): boolean => {
    let p = n.parent;
    while (p.kind === K.VariableDeclarationList || p.kind === K.VariableStatement) p = p.parent;
    return p.kind === K.SourceFile || p.kind === K.ModuleBlock;
  };
  const ownerFn = (n: AstNode): string | undefined => {
    let p = n.parent;
    while (p && p.kind !== K.SourceFile && !isFn(p) && p.kind !== K.FunctionDeclaration && p.kind !== K.MethodDeclaration) p = p.parent;
    return p ? (byRange.get(`${p.pos}:${p.end}`) ?? (p.parent && byRange.get(`${p.parent.pos}:${p.parent.end}`))) : undefined;
  };
  const callLabel = (callee: AstNode, args: AstNode[]): string | null => {
    let base = callee;
    while (base.kind === K.PropertyAccessExpression || base.kind === K.CallExpression) base = base.expression;
    if (base.kind !== K.Identifier && base.kind !== K.ThisKeyword) return null;
    /** Zincirdeki önceki fonksiyonlar ada girmez: router.route('/:id').get(…).delete → router.route('/:id').delete */
    const chain = (n: AstNode): string => {
      if (n.kind === K.PropertyAccessExpression) return `${chain(n.expression)}.${String(n.name.text)}`;
      if (n.kind !== K.CallExpression) return text.slice(begin(n), n.end);
      if (!(n.arguments as AstNode[]).some((a) => isFn(bare(a)))) return chain(n.expression) + text.slice(n.expression.end, n.end);
      return n.expression.kind === K.PropertyAccessExpression ? chain(n.expression.expression) : chain(n.expression);
    };
    const src = chain(callee).replace(/\s+/g, '');
    const first = args[0] && (args[0].kind === K.StringLiteral || args[0].kind === K.NoSubstitutionTemplateLiteral) ? String(args[0].text).slice(0, 60) : null;
    return src.length > 80 ? null : first === null ? src : `${src}('${first}')`;
  };

  children(root, { sym: null, type: false });

  for (const s of symbols) {
    if (!s.parent && exportedNames.has(s.name)) s.exported = true;
    if (s.kind === 'function' || s.kind === 'method' || s.kind === 'callback') s.complexity = 1 + (branches.get(s.id) ?? 0);
  }
  const reach = new Map<string, [string, string]>();
  for (const [name, target, isId] of props) {
    const to = isId ? target : symbols.find((s) => s.kind === 'function' && shortName(s.name) === target)?.id;
    if (to) reach.set(`${name}\n${to}`, [name, to]);
  }

  // Yorum ve boşluk değişikliği özeti değiştirmez; iç sembollerin içeriği dışarıda kalır.
  literals.sort((a, b) => a.start - b.start);
  const holesOf = new Map<string | null, Range[]>();
  for (const s of symbols) holesOf.set(s.parent, [...(holesOf.get(s.parent) ?? []), ...s.ranges]);
  const digest = (ranges: Range[], holes: Range[]): string => createHash('sha1').update(ranges.map((r) => normalize(text, r, holes, literals)).join('\u0002')).digest('base64url').slice(0, 16);
  for (const s of symbols) s.hash = digest(s.ranges, holesOf.get(s.id) ?? []);
  // Dosyaya fonksiyon ya da sabit eklemek üst düzey kodu değiştirmiş sayılmaz; geriye kalan "export const ;" kırıntıları atılır.
  const rest = normalize(text, { start: 0, end: text.length }, holesOf.get(null) ?? [], literals)
    .replace(/(?:\bexport )?(?:\bdeclare )?\b(?:const|let|var)[ ,]*(?:;|(?=\b(?:export|const|let|var|import)\b|$))/g, '')
    .replace(/;{2,}/g, ';')
    .replace(/^;|;$/g, '');
  const bodyHash = createHash('sha1').update(rest + (markup ? '\u0002' + markup : '')).digest('base64url').slice(0, 16);
  return { file, lines: starts.length, symbols, bodyHash, byRange, candidates, props: [...reach.values()], imports, globs, lineAt };
}

function normalize(text: string, { start, end }: Range, holes: Range[], literals: Range[]): string {
  const inside = holes.filter((h) => h.start >= start && h.end <= end && !(h.start === start && h.end === end)).sort((a, b) => a.start - b.start || b.end - a.end);
  let lo = 0, hi = literals.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (literals[mid]!.start < start) lo = mid + 1;
    else hi = mid;
  }
  let out = '', gap = false, h = 0, l = lo;
  const word = /[\w$\u0080-\uffff]/;
  const add = (s: string): void => {
    if (gap && out && word.test(out[out.length - 1]!) && word.test(s[0]!)) out += ' ';
    gap = false;
    out += s;
  };
  for (let i = start; i < end; ) {
    while (h < inside.length && inside[h]!.start < i) h++;
    if (h < inside.length && inside[h]!.start === i) {
      i = inside[h++]!.end;
      continue;
    }
    while (l < literals.length && literals[l]!.start < i) l++;
    if (l < literals.length && literals[l]!.start === i && literals[l]!.end <= end && literals[l]!.end > i) {
      const e = literals[l++]!.end;
      add(text.slice(i, e));
      i = e;
      continue;
    }
    const c = text[i]!;
    if (c === '/' && text[i + 1] === '/') {
      const e = text.indexOf('\n', i);
      i = e < 0 ? end : e;
      gap = true;
    } else if (c === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2);
      i = e < 0 ? end : e + 2;
      gap = true;
    } else if (/\s/.test(c)) {
      gap = true;
      i++;
    } else {
      add(c);
      i++;
    }
  }
  return out;
}

export interface LinkContext {
  compiler: Compiler;
  outlineOf: (file: string) => Outline | null;
  hasFile: (file: string) => boolean;
  files: () => Iterable<string>;
  /** Kısa ad → o adı taşıyan semboller. */
  named: (short: string) => readonly string[];
  /** Özellik adı → `x.ad()` ile çağrılabilecek semboller. */
  reachable: (prop: string) => readonly string[];
  symbol: (id: string) => SymbolNode | undefined;
  childrenOf: (id: string) => readonly string[];
}

/** a, b'nin kendisi ya da onu saran sembol mü? */
function isAncestor(a: string, b: string, ctx: LinkContext): boolean {
  for (let x: string | null | undefined = b; x; x = ctx.symbol(x)?.parent) if (x === a) return true;
  return false;
}

/** Bir dosyanın bağlantılarını derleyiciye sorarak çıkarır. */
export function link(o: Outline, ctx: LinkContext): FileResult {
  const { compiler, file } = { compiler: ctx.compiler, file: o.file };
  const K = compiler.K;
  const edges = new Map<string, Edge>();
  const add = (from: string, to: string, kind: EdgeKind, certain: boolean, reason: Reason, line: number, args?: number): Edge | null => {
    if (from === to) return null;
    const key = `${from}\n${to}`;
    const old = edges.get(key);
    let e = old;
    if (!old) edges.set(key, (e = { from, to, kind, certain, reason, line, count: 1 }));
    else if (certain && !old.certain) edges.set(key, (e = { from, to, kind, certain, reason, line, count: old.count + 1 }));
    else {
      old.count++;
      if (certain === old.certain && old.kind === 'type' && kind !== 'type') old.kind = kind;
    }
    if (args !== undefined && certain) (e!.calls ??= []).push([line, args]);
    return e!;
  };

  // Dosyadan dosyaya
  const specs = o.imports.map((i) => i.node);
  const found = compiler.resolve(file, specs);
  o.imports.forEach((im, i) => {
    const target = found[i]?.decls[0]?.file ?? relative(file, im.spec, ctx.hasFile);
    if (!target) return;
    const had = edges.get(`${file}\n${target}`);
    const e = add(file, target, 'import', true, 'resolved', im.line);
    if (!e) return;
    if (im.typeOnly && (!had || had.typeOnly)) e.typeOnly = true;
    else delete e.typeOnly;
    if (im.reexport) e.reexport = true;
  });
  /** Adı çalışırken belli olan içe aktarmaların adayları; dışa verdikleri fonksiyonlar da adaydır. */
  const maybe = new Set<string>();
  for (const g of o.globs) for (const f of ctx.files()) if (f !== file && g.pattern.test(f)) maybe.add(f), add(file, f, 'import', false, 'dynamic-import', g.line);

  // Sembolden sembole. Repoda hiç geçmeyen adlar derleyiciye yalnızca çağrıysa sorulur.
  const local = new Set<string>();
  for (const c of o.candidates) if (c.node.parent.kind === K.ImportSpecifier || c.node.parent.kind === K.ImportClause) local.add(String(c.node.text));
  const ask = o.candidates.filter((c) => c.use === 'call' || c.use === 'extends' || ctx.named(String(c.node.text)).length > 0 || aliased(o, String(c.node.text)));
  const answers = compiler.resolve(file, ask.map((c) => c.node));
  let unresolved = 0;
  /** Adın geçtiği yer → karşılığı. Yol takibi aynı yanıtları kullanır. */
  const known = new Map<string, Link[]>();
  const note = (n: AstNode, to: string, certain: boolean): void => {
    const k = `${n.pos}:${n.end}`, list = known.get(k) ?? [];
    if (!list.some((l) => l[0] === to)) known.set(k, [...list, [to, certain]]);
  };
  ask.forEach((c, i) => {
    const r = answers[i];
    const line = o.lineAt(c.node.getStart());
    if (!r) {
      // Vue şablonunda geçen ad, bileşenin kendi `methods` ya da `computed` üyesi olabilir.
      if (c.from === file && /\.vue$/i.test(file) && c.node.parent.kind !== K.PropertyAccessExpression && (c.use === 'call' || c.use === 'ref')) {
        const own = ctx.named(String(c.node.text)).filter((s) => ctx.symbol(s)!.file === file && /^default\.(?:methods|computed|setup)\./.test(ctx.symbol(s)!.name));
        if (own.length === 1) return void (add(file, own[0]!, c.use, false, 'name', line), note(c.node, own[0]!, false));
      }
      if (c.use !== 'call') return;
      unresolved++;
      const name = String(c.node.text);
      const access = c.node.parent.kind === K.PropertyAccessExpression;
      const options = access && !COMMON.has(name) ? [...ctx.reachable(name), ...ctx.named(name).filter((s) => maybe.has(ctx.symbol(s)!.file) && !ctx.symbol(s)!.parent && isCallable(ctx.symbol(s)))] : [];
      if (options.length && options.length <= 3) for (const to of options) if (!isAncestor(to, c.from, ctx)) (add(c.from, to, 'call', false, 'name', line), note(c.node, to, false));
      return;
    }
    for (const d of r.decls) {
      const to = symbolOf(d, c.from, ctx, K);
      if (!to) continue;
      if (c.use !== 'type' && c.use !== 'key') note(c.node, to, true);
      if (c.use === 'key') {
        const use = keyUse(c.node, K);
        if (!use) continue;
        const owner = ctx.symbol(to);
        if (owner?.kind !== 'variable') continue;
        const wanted = (k: string): boolean => {
          const rest = ctx.symbol(k)!.name.slice(owner.name.length + 1).split('.');
          return isCallable(ctx.symbol(k)) && (use === '*' || (use === '()' ? rest.length === 1 : rest.length === 2 && rest[1] === use));
        };
        for (const k of ctx.childrenOf(to).filter(wanted).slice(0, 40)) if (!isAncestor(k, c.from, ctx)) add(c.from, k, 'call', false, 'dynamic-key', line);
        if (use === '()' || use === '*')
          for (const v of objectValues(d, K))
            for (const t of compiler.resolve(d.file, [v])[0]?.decls ?? []) {
              const f = symbolOf(t, c.from, ctx, K);
              if (f && isCallable(ctx.symbol(f))) add(c.from, f, 'call', false, 'dynamic-key', line);
            }
        continue;
      }
      if (isAncestor(to, c.from, ctx)) continue;
      const kind: EdgeKind = c.use === 'extends' ? 'extends' : c.use === 'type' ? 'type' : ctx.symbol(to)?.kind === 'type' ? 'type' : c.use;
      add(c.from, to, kind, true, 'resolved', line, kind === 'call' ? c.args : undefined);
    }
  });
  const ast = compiler.ast(file);
  const fileAt = (n: AstNode): string | null => {
    const i = specs.findIndex((s) => s.pos === n.pos && s.end === n.end);
    return i < 0 ? null : (found[i]?.decls[0]?.file ?? relative(file, o.imports[i]!.spec, ctx.hasFile));
  };
  const flow = ast && facts(o, ast, K, (n) => known.get(`${n.pos}:${n.end}`) ?? [], fileAt, (id) => /^(?:function|method|callback|class)$/.test(ctx.symbol(id)?.kind ?? ''), [...edges.values()]);
  return {
    ...(flow ? { facts: flow } : {}),
    file: { path: file, lines: o.lines, analyzed: true, unresolved },
    symbols: o.symbols.map(({ ranges: _r, hasBody: _h, ...s }) => s),
    edges: [...edges.values()],
    bodyHash: o.bodyHash,
    props: o.props,
  };
}

/** nesne[ad] nasıl kullanılıyor: '()' çağrılıyor, 'x' .x okunuyor, '*' başka yere veriliyor, null yalnızca var mı diye bakılıyor. */
function keyUse(node: AstNode, K: Kinds): string | null {
  let n = node.parent;
  while (n.kind !== K.ElementAccessExpression) n = n.parent;
  let p = n.parent;
  while (p.kind === K.ParenthesizedExpression || p.kind === K.NonNullExpression || p.kind === K.AsExpression) (n = p), (p = p.parent);
  if (p.kind === K.CallExpression) return p.expression === n ? '()' : '*';
  if (p.kind === K.PropertyAccessExpression) return String(p.name.text);
  if (p.kind === K.BinaryExpression) {
    const op = p.operatorToken.kind;
    if (op === K.EqualsToken) return p.left === n ? null : '*';
    return op === K.BarBarToken || op === K.QuestionQuestionToken || (op === K.AmpersandAmpersandToken && p.right === n && p.parent.kind !== K.ArrowFunction && p.parent.kind !== K.IfStatement) ? '*' : null;
  }
  if (p.kind === K.ArrowFunction) {
    const call = p.parent;
    return call.kind === K.CallExpression && call.expression.kind === K.PropertyAccessExpression && /^(?:filter|some|every|find|findIndex|findLast)$/.test(String(call.expression.name.text)) ? null : '*';
  }
  if (p.kind === K.ConditionalExpression) return p.condition === n ? null : '*';
  return p.kind === K.PrefixUnaryExpression || p.kind === K.IfStatement || p.kind === K.WhileStatement || p.kind === K.TypeOfExpression || p.kind === K.DeleteExpression || p.kind === K.TemplateSpan || p.kind === K.ExpressionStatement ? null : '*';
}

const isCallable = (s: SymbolNode | undefined): boolean => !!s && (s.kind === 'function' || s.kind === 'method');

/** Bu ad dosyada başka bir addan içe aktarılmış mı? (import { a as b }) */
function aliased(o: Outline, name: string): boolean {
  let set = aliasCache.get(o);
  if (!set) {
    set = new Set();
    for (const im of o.imports) {
      const names = (n: any): void => {
        if (!n) return;
        if (n.name?.text) set!.add(String(n.name.text));
        if (n.namedBindings) names(n.namedBindings);
        for (const e of n.elements ?? []) names(e);
      };
      const p = im.node.parent;
      names(p?.importClause);
      // const x = require('…')
      if (p?.parent?.name) names(p.parent.name.elements ? p.parent.name : p.parent);
    }
    aliasCache.set(o, set);
  }
  return set.has(name);
}
const aliasCache = new WeakMap<Outline, Set<string>>();

/** { a, b: c } içindeki, adı başka yerde tanımlı değerler. */
function objectValues(d: Decl, K: Kinds): AstNode[] {
  const init = d.node.kind === K.VariableDeclaration ? d.node.initializer : undefined;
  if (init?.kind !== K.ObjectLiteralExpression) return [];
  return (init.properties as AstNode[]).flatMap((p) => (p.kind === K.ShorthandPropertyAssignment ? [p.name] : p.kind === K.PropertyAssignment && p.initializer.kind === K.Identifier ? [p.initializer] : []));
}

/** Tanım düğümünün haritadaki karşılığı. Yerel değişken ve parametrelerin karşılığı yoktur. */
function symbolOf(d: Decl, from: string, ctx: LinkContext, K: Kinds): string | null {
  const o = ctx.outlineOf(d.file);
  if (!o) return null;
  const direct = o.byRange.get(`${d.pos}:${d.end}`);
  if (direct) return direct;
  if (d.kind === K.SourceFile) return null;
  if (d.kind === K.PropertyAssignment || d.kind === K.PropertyDeclaration || d.kind === K.PropertySignature || d.kind === K.EnumMember || d.kind === K.Constructor || d.kind === K.MethodSignature || d.kind === K.MethodDeclaration || d.kind === K.ShorthandPropertyAssignment) {
    let best = null as { id: string; size: number } | null;
    const start = d.node.getStart();
    for (const s of o.symbols) for (const r of s.ranges) if (r.start <= start && r.end >= d.end && r.end - r.start < (best?.size ?? Infinity)) best = { id: s.id, size: r.end - r.start };
    // Yalnızca veri taşıyan kaplar: tür, sınıf ve üst düzey değişken
    const kind = best && ctx.symbol(best.id)?.kind;
    return best && (kind === 'type' || kind === 'class' || kind === 'variable') && !isAncestor(best.id, from, ctx) ? best.id : null;
  }
  return null;
}

/** Derleyicinin bulamadığı göreli adresler (ör. dışa aktarımı olmayan betikler). */
export function relative(file: string, spec: string, has: (f: string) => boolean): string | null {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.join(path.posix.dirname(file), spec);
  const stem = base.replace(/\.[cm]?js$/, '');
  for (const s of ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '/index.ts', '/index.tsx', '/index.js']) {
    if (has(base + s) && base + s !== file) return base + s;
    if (s.startsWith('.t') && has(stem + s)) return stem + s;
  }
  return null;
}
