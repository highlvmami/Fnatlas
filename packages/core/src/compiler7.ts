import { readFileSync } from 'node:fs';
import path from 'node:path';
import { API, type Project, type Snapshot, type Symbol as Sym, type SyntheticProjectId } from 'typescript/sync';
import { serverFS } from 'typescript/fs';
import { SyntaxKind } from 'typescript/ast';
import { aliasTarget, type Ast, type AstNode, type Compiler, type Decl, type Kinds, type Resolved } from './compiler.ts';
import type { Group } from './config.ts';
import { convert, isSfc, SFC_GLOBALS, type Sfc } from './sfc.ts';

const ALIAS = 2097152;

/** TypeScript 7.1: derleyici ayrı bir yerel süreçte çalışır, sonuçlar gerektikçe alınır. */
export function createCompiler7(root: string, groups: Group[], tsserverPath?: string): Compiler {
  const base = root.replace(/\\/g, '/').replace(/\/$/, '');
  /** Svelte ve Vue dosyaları derleyiciye `X.svelte.ts` adıyla, çevrilmiş hâlde verilir. */
  const abs = (f: string): string => `${base}/${f}${isSfc(f) ? '.ts' : ''}`;
  const extra = `${base}/__fnatlas_sfc.d.ts`;
  let current = groups;
  const hasSfc = (list: Group[]): boolean => list.some((g) => g.files.some(isSfc));
  let virtual = false;
  const converted = new Map<string, Sfc | null>();
  const sfc = (f: string): Sfc | null => {
    let c = converted.get(f);
    if (c === undefined) {
      try {
        c = convert(f, readFileSync(`${base}/${f}`, 'utf8'));
      } catch {
        c = null;
      }
      converted.set(f, c);
    }
    return c;
  };
  const fs = {
    directoryExists: serverFS.useOS, getAccessibleEntries: serverFS.useOS, realpath: serverFS.useOS, stat: serverFS.useOS, writeFile: serverFS.noop, removeFile: serverFS.noop,
    fileExists: (p: string) => p === extra || (/\.(?:svelte|vue)\.ts$/i.test(p) && real.has(p.toLowerCase())) || serverFS.useOS,
    readFile: (p: string) => {
      if (p === extra) return SFC_GLOBALS;
      const f = /\.(?:svelte|vue)\.ts$/i.test(p) ? real.get(p.toLowerCase()) : undefined;
      return f && isSfc(f) ? (sfc(f)?.code ?? '') : serverFS.useOS;
    },
  };
  const spawn = (): API => {
    virtual = hasSfc(current);
    return new API({ cwd: base, ...(tsserverPath ? { tsserverPath } : {}), ...(virtual ? { fs } : {}) } as never);
  };
  let owner = new Map<string, number>();
  let real = new Map<string, string>();
  const params = (g: Group) => ({ rootFiles: [...g.files.map(abs), ...(g.files.some(isSfc) ? [extra] : [])], compilerOptions: g.options as never });
  const index = (): void => {
    owner = new Map();
    real = new Map();
    current.forEach((g, i) => g.files.forEach((f) => (owner.set(f, i), real.set(abs(f).toLowerCase(), f))));
  };
  let snap!: Snapshot;
  let ids: SyntheticProjectId[] = [];
  let projects: Project[] = [];
  index();
  let api = spawn();
  const load = (): void => {
    snap = api.createSnapshot({ createPrograms: current.map(params) });
    ids = snap.operation.createdPrograms!.map((p) => p.id);
    projects = ids.map((id) => snap.getProject(id)!);
    index();
  };
  load();

  /** Yalnızca başka bir ada işaret eden tanımların asıl hedefi. */
  const follow = (node: AstNode, p: Project): Sym | undefined => {
    if (node.kind === SyntaxKind.ShorthandPropertyAssignment) return p.checker.getShorthandAssignmentValueSymbol(node as never);
    if (node.kind === SyntaxKind.BindingElement && node.parent.kind === SyntaxKind.ObjectBindingPattern && !node.dotDotDotToken) {
      const key = node.propertyName ?? node.name;
      const type = key.kind === SyntaxKind.Identifier ? p.checker.getTypeAtLocation(node.parent as never) : undefined;
      return type && p.checker.getPropertyOfType(type, key.text);
    }
    const target = aliasTarget(node, SyntaxKind as never);
    return target && p.checker.getSymbolAtLocation(target as never);
  };
  const declOf = (s: Sym | undefined, p: Project, seen = 0): Resolved | null => {
    if (!s) return null;
    if (s.flags & ALIAS) {
      const target = p.checker.getAliasedSymbol(s);
      return target && !(target.flags & ALIAS) && target.name !== 'unknown' ? declOf(target, p, seen) : null;
    }
    const handles = s.declarations;
    if (!handles.length) return null;
    const decls: Decl[] = [];
    for (const h of handles) {
      const file = real.get(String(h.path).toLowerCase());
      if (!file) continue;
      const node = h.resolve(p) as unknown as AstNode | undefined;
      if (!node) continue;
      const next = seen < 6 ? follow(node, p) : undefined;
      const v = next ? declOf(next, p, seen + 1) : null;
      if (v?.decls.length) {
        decls.push(...v.decls);
        continue;
      }
      decls.push({ file, kind: node.kind, pos: node.pos, end: node.end, node });
    }
    return { decls };
  };

  return {
    version: '7.1',
    K: SyntaxKind as unknown as Kinds,
    ast(file): Ast | null {
      const i = owner.get(file);
      const sf = i === undefined ? undefined : projects[i]!.program.getSourceFile(abs(file) as never);
      return sf ? { root: sf as unknown as AstNode, text: sf.text, ...(isSfc(file) ? { markup: sfc(file)?.markup ?? '' } : {}) } : null;
    },
    resolve(file, nodes) {
      const p = projects[owner.get(file) ?? -1];
      if (!p || !nodes.length) return nodes.map(() => null);
      const memo = new Map<number, Resolved | null>();
      return (p.checker.getSymbolAtLocation(nodes as never) as unknown as (Sym | undefined)[]).map((s) => {
        if (!s) return null;
        let r = memo.get(s.id);
        if (r === undefined) memo.set(s.id, (r = declOf(s, p)));
        return r;
      });
    },
    update({ changed, created, deleted }, next) {
      for (const f of [...changed, ...created, ...deleted]) converted.delete(f);
      const doc = (list: string[]): string[] => list.map((f) => path.posix.normalize(abs(f)));
      const same = next.length === current.length && next.every((g, i) => g.key === current[i]!.key && g.files.length === current[i]!.files.length && g.files.every((f, j) => f === current[i]!.files[j]) && JSON.stringify(g.options) === JSON.stringify(current[i]!.options));
      const fileNotifications = { changed: doc(changed), created: doc(created), deleted: doc(deleted) } as never;
      const sameKeys = next.length === current.length && next.every((g, i) => g.key === current[i]!.key);
      current = next;
      try {
        if (!sameKeys || (!virtual && hasSfc(next))) throw new Error('grup listesi değişti');
        if (!same) index();
        const old = snap;
        snap = old.update({ fileNotifications, ensurePrograms: true, ...(same ? {} : { reconfigurePrograms: next.map((g, i) => ({ id: ids[i]!, ...params(g) })) }) });
        projects = ids.map((id) => snap.getProject(id)!);
        if (!same) index();
        old.dispose();
      } catch {
        // Yeni tsconfig eklendi ya da derleyici süreci çöktü: baştan başlatılır.
        try {
          api.close();
        } catch {
          /* süreç zaten kapanmış */
        }
        api = spawn();
        load();
      }
    },
    close: () => api.close(),
  };
}
