import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { SymbolKind, SymbolNode } from '../model.ts';
import type { Lang, Param } from './ir.ts';

/** Söz dizimi ağacının düz hâli; ayrıştırıcının belleği hemen bırakılır. */
export interface N { t: string; f: string; s: number; e: number; c: N[] }
export interface Tree { root: N; text: string; /** Yorum dışındaki en küçük parçalar: başlangıç, bitiş, başlangıç… */ leaves: number[] }

const WASM: Record<Lang, string> = { python: 'tree-sitter-python.wasm', go: 'tree-sitter-go.wasm', csharp: 'tree-sitter-c-sharp.wasm' };
let lib: typeof import('@vscode/tree-sitter-wasm') | null = null;
const parsers = new Map<Lang, InstanceType<typeof import('@vscode/tree-sitter-wasm').Parser>>();

/** Paketlenmiş programda yanındaki `dil` klasöründe, geliştirirken node_modules içindedir. */
function wasm(name: string): Uint8Array {
  const near = path.join(import.meta.dirname, 'dil', name);
  return readFileSync(existsSync(near) ? near : path.join(path.dirname(createRequire(import.meta.url).resolve('@vscode/tree-sitter-wasm')), name));
}
/** Yalnızca repoda geçen diller yüklenir. */
export async function load(langs: Iterable<Lang>): Promise<void> {
  for (const l of langs) {
    if (parsers.has(l)) continue;
    if (!lib) {
      const m = await import('@vscode/tree-sitter-wasm');
      lib = (m as unknown as { default?: typeof m }).default ?? m;
      await lib.Parser.init({ wasmBinary: wasm('tree-sitter.wasm') } as never);
    }
    const p = new lib.Parser();
    p.setLanguage(await lib.Language.load(wasm(WASM[l])));
    parsers.set(l, p);
  }
}
export const ready = (l: Lang): boolean => parsers.has(l);

const WHOLE = /^(?:string|interpreted_string_literal|raw_string_literal|rune_literal|string_literal|verbatim_string_literal|character_literal|interpolated_string_expression)$/;

/** Dil bilgisinin henüz tanımadığı yazımlar, aynı uzunlukta tanıdığı bir karşılıkla ayrıştırılır. */
const readable = (text: string): string =>
  text
    .replace(/^#[:!].*$/gm, (m) => '//' + ' '.repeat(m.length - 2))
    .replace(/(\?\s*)\[\](?=\s*:)/g, '$10 ')
    .replace(/(:\s*)\[\](?=\s*[;,)])/g, '$10 ')
    .replace(/(?<=(?:[(=,<>+\-&|?:]|\breturn)\s*)\*\((\w+)\*\)/g, ' ($1 )')
    .replace(/\[(type|field|event|method|param|return|property|assembly|module)(?=\s*,)/g, (m) => '[' + '_'.repeat(m.length - 1));

export function parse(lang: Lang, text: string): Tree | null {
  const tree = parsers.get(lang)?.parse(lang === 'csharp' ? readable(text) : text);
  if (!tree) return null;
  const leaves: number[] = [];
  const cur = tree.walk();
  const visit = (quiet: boolean): N => {
    const t = cur.nodeType, s = cur.startIndex, e = cur.endIndex;
    const n: N = { t, f: cur.currentFieldName ?? '', s, e, c: [] };
    const whole = WHOLE.test(t);
    if (!quiet && whole) leaves.push(s, e);
    if (cur.gotoFirstChild()) {
      do {
        const ct = cur.nodeType;
        if (ct === 'comment') continue;
        const c = visit(quiet || whole);
        if (cur.nodeIsNamed || ct === 'this' || ct === 'base') n.c.push(c);
      } while (cur.gotoNextSibling());
      cur.gotoParent();
      // Python'da girinti anlam taşır; bloğun bittiği yer özete girer.
      if (!quiet && lang === 'python' && t === 'block') leaves.push(-1, e);
    } else if (!quiet && !whole && e > s) leaves.push(s, e);
    return n;
  };
  const root = visit(false);
  cur.delete();
  tree.delete();
  return { root, text, leaves };
}

export const field = (n: N, f: string): N | undefined => n.c.find((x) => x.f === f);
export const kid = (n: N, ...t: string[]): N | undefined => n.c.find((x) => t.includes(x.t));

/** Sembolleri toplar, satır ve içerik özetlerini çıkarır. */
export class Symbols {
  readonly list: (SymbolNode & { ranges: [number, number][] })[] = [];
  private readonly used = new Map<string, number>();
  private readonly starts = [0];
  /** Üst düzey kodun özetine girmeyen yerler (paket adı, using satırları). */
  readonly skip: [number, number][] = [];
  readonly tree: Tree;
  private readonly file: string;
  private readonly branch: RegExp;
  constructor(tree: Tree, file: string, branch: RegExp) {
    this.tree = tree;
    this.file = file;
    this.branch = branch;
    for (let i = tree.text.indexOf('\n'); i >= 0; i = tree.text.indexOf('\n', i + 1)) this.starts.push(i + 1);
  }
  get lines(): number { return this.starts.length; }
  lineAt = (pos: number): number => {
    let lo = 0, hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid]! <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  add(name: string, kind: SymbolKind, n: { s: number; e: number }, parent: string | null, exported: boolean, ps?: Param[], code?: N): string {
    const seen = (this.used.get(name) ?? 0) + 1;
    this.used.set(name, seen);
    if (seen > 1) name += `~${seen}`;
    const id = `${this.file}#${name}`;
    const params = ps && paramsOf(ps);
    this.list.push({ id, file: this.file, name, kind, line: this.lineAt(n.s), endLine: this.lineAt(Math.max(n.s, n.e - 1)), parent, hash: '', ...(params ? { params } : {}), ...(exported ? { exported } : {}), ...(code ? { complexity: 1 + this.count(code) } : {}), ranges: [[n.s, n.e]] });
    return id;
  }
  private count(n: N): number {
    let c = 0;
    for (const x of n.c) if (!/^(?:function_definition|local_function_statement|class_definition)$/.test(x.t)) c += +this.branch.test(x.t) + this.count(x);
    return c;
  }
  finish(): { symbols: SymbolNode[]; bodyHash: string } {
    const { leaves, text } = this.tree;
    // Her parça, onu saran en dar sembole yazılır.
    const order = this.list.map((s, i) => ({ s: s.ranges[0]![0], e: s.ranges[0]![1], i })).concat(this.skip.map(([s, e]) => ({ s, e, i: -2 }))).sort((a, b) => a.s - b.s || b.e - a.e || a.i - b.i);
    const parts: string[][] = this.list.map(() => []), rest: string[] = [];
    const stack: { e: number; i: number }[] = [];
    let next = 0;
    for (let l = 0; l < leaves.length; l += 2) {
      const block = leaves[l] === -1, s = block ? leaves[l + 1]! - 1 : leaves[l]!, e = leaves[l + 1]!;
      while (next < order.length && order[next]!.s <= s) stack.push(order[next++]!);
      while (stack.length && stack[stack.length - 1]!.e <= s) stack.pop();
      const top = stack.findLast((x) => x.e > s);
      const word = block ? '\u0001' : text.slice(s, e);
      if (!top) rest.push(word);
      else if (top.i >= 0) parts[top.i]!.push(word);
    }
    const sha = (x: string[]): string => createHash('sha1').update(x.join('\u0002')).digest('base64url').slice(0, 16);
    this.list.forEach((s, i) => (s.hash = sha(parts[i]!)));
    // Aynı satırda tanımlanan adlar (a, b = 1, 2) aynı içeriği paylaşır.
    for (const s of this.list) { const twin = this.list.find((x) => x !== s && x.ranges[0]![0] === s.ranges[0]![0] && x.ranges[0]![1] === s.ranges[0]![1]); if (twin && s.hash === sha([])) s.hash = twin.hash; }
    return { symbols: this.list.map(({ ranges: _, ...s }) => s), bodyHash: sha(rest) };
  }
}
export function paramsOf(ps: Param[]): { min: number; max: number | null } {
  return { min: ps.filter((p) => !p.opt && !p.rest).length, max: ps.some((p) => p.rest) ? null : ps.length };
}
