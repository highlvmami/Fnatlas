import type { Graph } from './graph.ts';
import { fileOf, type ImpactItem, type SymbolNode } from './model.ts';
import { isTest } from './names.ts';

export { isTest };
export const callable = (s: SymbolNode | undefined): boolean => !!s && (s.kind === 'function' || s.kind === 'method' || s.kind === 'callback');

/**
 * Verilen yerlerden kullanım yönünde ulaşılan her şey. true: kesin bağlantılarla, false: arada olası bağlantı var.
 * Bir dosyaya ulaşmak, onun üst düzey kodunu da çalıştırır.
 */
export function reach(graph: Graph, starts: Iterable<string>, intoCallbacks = false, inner: (id: string) => boolean = () => true): Map<string, boolean> {
  const seen = new Map<string, boolean>();
  const visit = (certainOnly: boolean): void => {
    const queue = certainOnly ? [...starts] : [...seen.keys()];
    if (certainOnly) for (const s of queue) seen.set(s, true);
    const go = (id: string, sure: boolean): void => {
      if (seen.has(id) || (certainOnly && !sure)) return;
      seen.set(id, sure);
      queue.push(id);
    };
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]!, sure = seen.get(id)!;
      const own = graph.symbols.get(id);
      if (own) go(own.file, sure);
      else if (intoCallbacks) for (const s of graph.results.get(id)?.symbols ?? []) if (s.kind === 'callback') go(s.id, sure);
      for (const e of graph.uses(id)) if (!e.typeOnly) go(e.to, sure && e.certain);
      // Kullanılan değişkenin (nesnenin) içindeki fonksiyonlar kendi bağlantılarıyla aranır; iç fonksiyonlar dıştakiyle çalışır.
      if (own?.kind !== 'class' && own?.kind !== 'variable') for (const k of graph.childrenOf(id)) if (inner(k)) go(k, false);
    }
  };
  visit(true);
  visit(false);
  return seen;
}

const testsOf = (graph: Graph): string[] => [...graph.results.keys()].filter(isTest);

/** Testlerden ulaşılan kod. Gerçek kapsama değildir: "bir testten buraya yol var" demektir. */
export function testedBy(graph: Graph): Map<string, boolean> {
  const tests = testsOf(graph);
  return reach(graph, tests.flatMap((f) => [f, ...graph.results.get(f)!.symbols.map((s) => s.id)]));
}

export interface Cycle {
  files: string[];
  /** Halkayı oluşturan en kısa yol; ilk dosya sonda yinelenmez. */
  loop: string[];
}

/** Birbirini döngüsel içe aktaran dosyalar (Tarjan). Yalnızca tür alan içe aktarmalar sayılmaz. */
export function cycles(graph: Graph): Cycle[] {
  const next = (f: string): string[] => graph.uses(f).filter((e) => e.kind === 'import' && !e.typeOnly).map((e) => e.to);
  const index = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], on = new Set<string>(), out: Cycle[] = [];
  for (const root of graph.results.keys()) {
    if (index.has(root)) continue;
    const work: { f: string; to: string[]; i: number }[] = [];
    const enter = (f: string): void => {
      index.set(f, index.size);
      low.set(f, index.get(f)!);
      stack.push(f);
      on.add(f);
      work.push({ f, to: next(f), i: 0 });
    };
    enter(root);
    while (work.length) {
      const w = work.at(-1)!;
      if (w.i < w.to.length) {
        const t = w.to[w.i++]!;
        if (!index.has(t)) enter(t);
        else if (on.has(t)) low.set(w.f, Math.min(low.get(w.f)!, index.get(t)!));
        continue;
      }
      work.pop();
      const up = work.at(-1);
      if (up) low.set(up.f, Math.min(low.get(up.f)!, low.get(w.f)!));
      if (low.get(w.f) !== index.get(w.f)) continue;
      const group: string[] = [];
      for (let f = ''; f !== w.f; ) (f = stack.pop()!), on.delete(f), group.push(f);
      if (group.length > 1) out.push({ files: group.sort(), loop: shortest(group, next) });
    }
  }
  return out.sort((a, b) => b.files.length - a.files.length);
}
function shortest(group: string[], next: (f: string) => string[]): string[] {
  const inside = new Set(group);
  let best: string[] = [];
  for (const start of group.slice(0, 200)) {
    const prev = new Map<string, string | null>([[start, null]]), queue = [start];
    search: for (let i = 0; i < queue.length; i++)
      for (const t of next(queue[i]!)) {
        if (t === start) {
          const loop: string[] = [];
          for (let f: string | null = queue[i]!; f; f = prev.get(f) ?? null) loop.unshift(f);
          if (!best.length || loop.length < best.length) best = loop;
          break search;
        }
        if (inside.has(t) && !prev.has(t)) (prev.set(t, queue[i]!), queue.push(t));
      }
    if (best.length === 2) break;
  }
  return best;
}

/** Etkilenen test dosyaları. Üst düzey kodu değişen dosyayı içe aktaran testler de alınır, ama "olası" sayılır. */
export function affectedTests(graph: Graph, items: ImpactItem[], files: { path: string }[]): { file: string; certain: boolean }[] {
  const out = new Map<string, boolean>();
  for (const i of items) {
    const f = fileOf(i.id);
    if (isTest(f) && graph.results.has(f)) out.set(f, (out.get(f) ?? false) || i.certain);
  }
  for (const f of files) if (isTest(f.path) && graph.results.has(f.path)) out.set(f.path, true);
  const bodies = items.filter((i) => i.depth === 0 && !i.id.includes('#')).map((i) => i.id);
  if (bodies.length) for (const f of graph.importers(bodies, true)) if (isTest(f) && !out.has(f)) out.set(f, false);
  return [...out].map(([file, certain]) => ({ file, certain })).sort((a, b) => a.file.localeCompare(b.file));
}
