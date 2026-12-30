import ts from 'typescript6';
import { aliasTarget, type AstNode, type Compiler, type Decl, type Kinds, type Resolved } from './compiler.ts';
import type { Group } from './config.ts';
import { convert, isSfc, SFC_GLOBALS } from './sfc.ts';

/** Yedek: TypeScript 6. Aynı doğruluk testleri bununla da çalışır. */
export function createCompiler6(root: string, groups: Group[]): Compiler {
  const base = root.replace(/\\/g, '/').replace(/\/$/, '');
  const abs = (f: string): string => `${base}/${f}${isSfc(f) ? '.ts' : ''}`;
  const extra = `${base}/__fnatlas_sfc.d.ts`;
  const sfcOf = (f: string): string | undefined => { const r = /\.(?:svelte|vue)\.ts$/i.test(f) ? real.get(f.toLowerCase()) : undefined; return r && isSfc(r) ? r : undefined; };
  const exists = (f: string): boolean => f === extra || !!sfcOf(f) || ts.sys.fileExists(f);
  const read = (f: string): string | undefined => {
    if (f === extra) return SFC_GLOBALS;
    const r = sfcOf(f), text = ts.sys.readFile(r ? `${base}/${r}` : f);
    return r && text !== undefined ? convert(r, text).code : text;
  };
  const versions = new Map<string, number>();
  const registry = ts.createDocumentRegistry();
  let current = groups;
  let owner = new Map<string, number>();
  let real = new Map<string, string>();
  const service = (i: number): ts.LanguageService =>
    ts.createLanguageService(
      {
        getScriptFileNames: () => [...current[i]!.files.map(abs), ...(current[i]!.files.some(isSfc) ? [extra] : [])],
        getScriptVersion: (f) => String(versions.get(f.toLowerCase()) ?? 0),
        getScriptSnapshot: (f) => {
          const t = read(f);
          return t === undefined ? undefined : ts.ScriptSnapshot.fromString(t);
        },
        getCurrentDirectory: () => base,
        getCompilationSettings: () => current[i]!.options as ts.CompilerOptions,
        getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
        fileExists: exists, readFile: read, readDirectory: ts.sys.readDirectory,
        directoryExists: ts.sys.directoryExists, getDirectories: ts.sys.getDirectories,
      },
      registry,
    );
  let services: ts.LanguageService[] = [];
  let programs: (ts.Program | undefined)[] = [];
  const setup = (): void => {
    owner = new Map();
    real = new Map();
    current.forEach((g, i) => g.files.forEach((f) => (owner.set(f, i), real.set(abs(f).toLowerCase(), f))));
    services = current.map((_, i) => service(i));
    programs = [];
  };
  setup();
  const program = (i: number): ts.Program => (programs[i] ??= services[i]!.getProgram()!);

  const follow = (d: ts.Declaration, c: ts.TypeChecker): ts.Symbol | undefined => {
    if (ts.isShorthandPropertyAssignment(d)) return c.getShorthandAssignmentValueSymbol(d);
    if (ts.isBindingElement(d) && ts.isObjectBindingPattern(d.parent) && !d.dotDotDotToken) {
      const key = d.propertyName ?? d.name;
      return ts.isIdentifier(key) ? c.getPropertyOfType(c.getTypeAtLocation(d.parent), key.text) : undefined;
    }
    const target = aliasTarget(d as unknown as AstNode, ts.SyntaxKind as never);
    return target && c.getSymbolAtLocation(target as unknown as ts.Node);
  };
  const declOf = (s: ts.Symbol | undefined, c: ts.TypeChecker, seen = 0): Resolved | null => {
    if (!s) return null;
    if (s.flags & ts.SymbolFlags.Alias) {
      const t = c.getAliasedSymbol(s);
      return t.flags & ts.SymbolFlags.Alias || t.name === 'unknown' ? null : declOf(t, c, seen);
    }
    if (!s.declarations?.length) return null;
    const decls: Decl[] = [];
    for (const decl of s.declarations) {
      // exports.x = … : TS 6 sol tarafı, TS 7 atamanın tümünü tanım sayar.
      const d = decl.parent && ts.isBinaryExpression(decl.parent) && decl.parent.left === (decl as ts.Node) ? decl.parent : decl;
      const file = real.get(d.getSourceFile().fileName.toLowerCase());
      if (!file) continue;
      const next = seen < 6 ? follow(d, c) : undefined;
      const v = next ? declOf(next, c, seen + 1) : null;
      if (v?.decls.length) {
        decls.push(...v.decls);
        continue;
      }
      decls.push({ file, kind: d.kind, pos: d.pos, end: d.end, node: d as unknown as AstNode });
    }
    return { decls };
  };

  return {
    version: '6.0',
    K: ts.SyntaxKind as unknown as Kinds,
    ast(file) {
      const i = owner.get(file);
      const sf = i === undefined ? undefined : program(i).getSourceFile(abs(file));
      return sf ? { root: sf as unknown as AstNode, text: sf.text, ...(isSfc(file) ? { markup: convert(file, ts.sys.readFile(`${base}/${file}`) ?? '').markup } : {}) } : null;
    },
    resolve(file, nodes) {
      const i = owner.get(file);
      if (i === undefined) return nodes.map(() => null);
      const c = program(i).getTypeChecker();
      const memo = new Map<ts.Symbol, Resolved | null>();
      return nodes.map((n) => {
        const s = c.getSymbolAtLocation(n as unknown as ts.Node);
        if (!s) return null;
        let r = memo.get(s);
        if (r === undefined) memo.set(s, (r = declOf(s, c)));
        return r;
      });
    },
    update({ changed, created, deleted }, next) {
      for (const f of [...changed, ...created, ...deleted]) {
        const k = abs(f).toLowerCase();
        versions.set(k, (versions.get(k) ?? 0) + 1);
      }
      if (JSON.stringify(next) === JSON.stringify(current)) programs = [];
      else {
        services.forEach((s) => s.dispose());
        current = next;
        setup();
      }
    },
    close: () => services.forEach((s) => s.dispose()),
  };
}
