import type { Graph } from './graph.ts';
import { fileOf, type Edge, type ImpactItem } from './model.ts';
import { affectedTests, isTest } from './reach.ts';

export interface DropUse {
  id: string;
  /** Kullanımın yazıldığı dosya ve satır. */
  file: string;
  line: number;
  /** Silinenlerin arasından kullanılan yer. */
  target: string;
  certain: boolean;
}
export interface Drop {
  id: string;
  /** Birlikte silinecek yerler (kendisi ve içindekiler). */
  gone: string[];
  /** Silinince bozulacak kullanımlar. */
  uses: DropUse[];
  /** Kullananlar ve onları kullananlar; 0. adım silinenlerin kendisidir. */
  items: ImpactItem[];
  /** Başka kullananı kalmayan yerler. Dinamik kullanım görülemediği için hep "olası"dır. */
  lonely: string[];
  tests: { file: string; certain: boolean }[];
}

/** Yerin kendisi ve içindekiler. Klasör adresi "/" ile biter. */
export function insideOf(graph: Graph, id: string): Set<string> {
  const own = new Set<string>([id]);
  if (id.endsWith('/')) for (const f of graph.results.keys()) if (f.startsWith(id)) own.add(f);
  for (const f of [...own]) for (const s of graph.results.get(f)?.symbols ?? []) own.add(s.id);
  for (const x of own) for (const c of graph.childrenOf(x)) own.add(c); // eklenenler de gezilir
  return own;
}

/** "Silsem ne olur?" Yalnızca grafiğe bakar; hiçbir dosyaya dokunmaz. */
export function drop(graph: Graph, id: string): Drop {
  const own = insideOf(graph, id), best = new Map<string, DropUse>();
  for (const x of own)
    for (const e of graph.usedBy(x)) {
      if (own.has(e.from)) continue;
      const key = `${e.from}\n${e.line}`, have = best.get(key), certain = e.certain && e.kind !== 'dispatch';
      // Aynı satırda hem sınıf hem yöntemi kullanılıyorsa tek satır yazılır.
      if (!have || (certain && !have.certain)) best.set(key, { id: e.from, file: e.at ?? fileOf(e.from), line: e.line, target: x, certain });
    }
  const uses = [...best.values()].sort((a, b) => Number(b.certain) - Number(a.certain) || a.file.localeCompare(b.file) || a.line - b.line);
  const gone = [...own].filter((x) => graph.has(x)), items = graph.impact(gone);
  return { id, gone, uses, items, lonely: lonely(graph, own), tests: affectedTests(graph, items, []).filter((t) => !own.has(t.file)) };
}

/** Silinenlerin kullandığı ve başka hiçbir yerden kullanılmayan tanımlar, zincirin sonuna kadar. */
function lonely(graph: Graph, own: Set<string>): string[] {
  const out = new Set<string>(), dead = new Set(own), queue = [...own];
  const top = (x: string): string => {
    let s = graph.symbols.get(x);
    while (s?.parent) s = graph.symbols.get(s.parent);
    return s?.id ?? x;
  };
  const alive = (e: Edge): boolean => e.kind !== 'import' && !dead.has(e.from);
  for (let i = 0; i < queue.length; i++)
    for (const e of graph.uses(queue[i]!)) {
      const t = top(e.to), s = graph.symbols.get(t);
      if (e.kind === 'import' || dead.has(t) || !s || s.kind === 'callback' || isTest(s.file)) continue;
      const inner = insideOf(graph, t);
      if ([...inner].some((x) => graph.usedBy(x).some((u) => !inner.has(u.from) && alive(u)))) continue;
      out.add(t);
      for (const x of inner) (dead.add(x), queue.push(x));
    }
  return [...out].sort();
}
