import type { Copy } from './copies.ts';
import type { Graph } from './graph.ts';
import { isCode } from './names.ts';
import { callable, cycles, isTest, testedBy } from './reach.ts';

/** Formül değişirse artar; eski puanlar yeniden hesaplanır. */
export const SCORE_VERSION = 1;
export const COMPLEX = 15, BIG = 600;

export interface ScorePart {
  key: 'complex' | 'copies' | 'cycles' | 'big' | 'tests';
  /** Bu başlığın en çok kaç puan götürebileceği. */
  weight: number;
  /** Ölçülen oran (0-1) ve puanın tamamının gittiği oran. */
  share: number;
  full: number;
  /** Oranın payı ve paydası. */
  bad: number;
  of: number;
  lost: number;
}
export interface Score {
  /** 0-100. */
  value: number;
  parts: ScorePart[];
}

/**
 * Sağlık puanı: 100'den her başlığın kaybı düşülür.
 * kayıp = ağırlık × min(1, oran / tam kayıp oranı). Tarihe bağlı hiçbir ölçü girmez, aynı kod hep aynı puanı alır.
 */
export function score(graph: Graph, copies: Copy[]): Score | null {
  const files = [...graph.results.values()].filter((r) => r.file.analyzed && isCode(r.file.path) && !isTest(r.file.path));
  const work = files.flatMap((r) => r.symbols.filter(callable)), lines = files.reduce((n, r) => n + r.file.lines, 0);
  if (!work.length || !lines) return null;
  const size = (s: { line: number; endLine: number }): number => s.endLine - s.line + 1;
  const twice = new Map<string, Set<number>>();
  for (const c of copies)
    for (const p of c.places.slice(1)) { // ilk yer asıl sayılır
      const at = twice.get(p.file) ?? twice.set(p.file, new Set()).get(p.file)!;
      for (let i = p.line; i <= p.endLine; i++) at.add(i);
    }
  const loops = new Set(cycles(graph).flatMap((c) => c.files)), seen = testedBy(graph);
  const part = (key: ScorePart['key'], weight: number, full: number, bad: number, of: number): ScorePart => {
    const share = of ? Math.min(1, bad / of) : 0;
    return { key, weight, share, full, bad, of, lost: Math.round(weight * Math.min(1, share / full) * 10) / 10 };
  };
  const parts = [
    part('complex', 30, 0.3, work.filter((s) => (s.complexity ?? 0) >= COMPLEX).reduce((n, s) => n + size(s), 0), work.reduce((n, s) => n + size(s), 0)),
    part('tests', 20, 1, work.filter((s) => !seen.has(s.id)).length, work.length),
    part('copies', 20, 0.2, files.reduce((n, r) => n + (twice.get(r.file.path)?.size ?? 0), 0), lines),
    part('cycles', 15, 0.25, files.filter((r) => loops.has(r.file.path)).length, files.length),
    part('big', 15, 0.6, files.filter((r) => r.file.lines > BIG).reduce((n, r) => n + r.file.lines, 0), lines),
  ];
  return { value: Math.max(0, Math.round(100 - parts.reduce((n, p) => n + p.lost, 0))), parts };
}
