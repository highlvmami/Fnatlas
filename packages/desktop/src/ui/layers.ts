import type { Audit } from '@fnatlas/core';
import type { Graph } from '@fnatlas/core/graph';
import { covered, type Coverage } from '@fnatlas/core/lcov';
import { callable, isTest } from '@fnatlas/core/reach';
import type { Layer } from '../api.ts';
import type { Tint } from './gl.ts';
import type { Box } from './layout.ts';

type Rgb = [number, number, number];
/** Karar noktası bu sayıya ulaşınca renk doyar. */
const FULL = 20;

/** Kutuların katman rengi. Bilgisi olmayan kutu boyanmaz. */
export function painter(layer: Layer, graph: Graph, color: (name: string) => Rgb, tested: () => Map<string, boolean>, churn: Record<string, number>, report: Coverage, audit: Audit | null): ((b: Box) => Tint | null) | null {
  if (layer === 'none') return null;
  if (layer === 'churn') {
    const c = color('layer-churn'), max = Math.max(1, ...Object.values(churn));
    return (b) => (b.kind === 'file' && churn[b.id] ? [...c, 0.08 + 0.64 * Math.sqrt(churn[b.id]! / max)] : null);
  }
  if (layer === 'complexity') {
    const c = color('layer-complexity');
    const value = (n: number): Tint | null => (n > 1 ? [...c, 0.72 * Math.min(1, (n - 1) / (FULL - 1)) ** 0.7] : null);
    return (b) => (b.kind === 'folder' ? null : value(b.kind === 'file' ? Math.max(0, ...(graph.results.get(b.id)?.symbols ?? []).map((s) => s.complexity ?? 0)) : (graph.symbols.get(b.id)?.complexity ?? 0)));
  }
  if (layer === 'copies' || layer === 'todos' || layer === 'rules') {
    if (!audit) return () => null;
    const spots = new Map<string, [number, number][]>(), add = (f: string, from: number, to: number): void => void (spots.get(f) ?? spots.set(f, []).get(f)!).push([from, to]);
    if (layer === 'copies') for (const c of audit.copies) for (const p of c.places) add(p.file, p.line, p.endLine);
    if (layer === 'todos') for (const x of audit.todos) add(x.file, x.line, x.line);
    const c = color(layer === 'copies' ? 'layer-complexity' : layer === 'todos' ? 'layer-churn' : 'layer-untested'), target = color('layer-churn');
    if (layer === 'rules') {
      const from = new Set(audit.rules.violations.flatMap((v) => [v.from, v.at])), to = new Set(audit.rules.violations.flatMap((v) => [v.to, v.to.split('#')[0]!]));
      return (b) => (from.has(b.id) ? [...c, 0.6] : to.has(b.id) ? [...target, 0.4] : null);
    }
    return (b) => {
      const s = graph.symbols.get(b.id), list = b.kind === 'folder' ? undefined : spots.get(s?.file ?? b.id);
      if (!list) return null;
      const from = s?.line ?? 1, to = s?.endLine ?? graph.results.get(b.id)?.file.lines ?? 1;
      const hit = list.reduce((n, [x, y]) => n + Math.max(0, Math.min(y, to) - Math.max(x, from) + 1), 0);
      return hit ? [...c, layer === 'todos' ? Math.min(0.65, 0.25 + 0.1 * hit) : 0.15 + 0.5 * Math.min(1, hit / (to - from + 1))] : null;
    };
  }
  if (layer === 'coverage') {
    const yes = color('layer-tested'), no = color('layer-untested');
    return (b) => {
      const s = graph.symbols.get(b.id), rows = report[s?.file ?? b.id];
      const n = b.kind === 'folder' ? null : s ? covered(rows, s.line, s.endLine) : covered(rows);
      return n === null ? null : n < 0.5 ? [...no, 0.2 + 0.4 * (1 - 2 * n)] : [...yes, 0.2 + 0.4 * (2 * n - 1)];
    };
  }
  const yes = color('layer-tested'), no = color('layer-untested'), seen = tested();
  const paint = (id: string): Tint => (seen.has(id) ? [...yes, seen.get(id) ? 0.5 : 0.2] : [...no, 0.42]);
  return (b) => {
    if (b.kind === 'folder' || isTest(b.kind === 'file' ? b.id : (graph.symbols.get(b.id)?.file ?? ''))) return null;
    if (b.kind !== 'file') return callable(graph.symbols.get(b.id)) ? paint(b.id) : null;
    // Dosyada en az bir fonksiyona ulaşılıyorsa ulaşılmış sayılır; içi açılınca tek tek görünür.
    const own = (graph.results.get(b.id)?.symbols ?? []).filter(callable).map((s) => s.id);
    if (!own.length) return null;
    const hit = own.filter((id) => seen.has(id));
    return hit.length ? [...yes, hit.some((id) => seen.get(id)) ? 0.12 + (0.38 * hit.length) / own.length : 0.16] : [...no, 0.42];
  };
}
