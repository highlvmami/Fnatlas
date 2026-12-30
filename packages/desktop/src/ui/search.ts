import type { Graph } from '@fnatlas/core/graph';
import { fold } from './fold.ts';

/** Harfler sırayla geçiyorsa puan verir: tam ad, baştan eşleşme ve kelime başı öne geçer. */
export function score(name: string, q: string): number {
  const n = fold(name);
  if (n === q) return 1000;
  const at = n.indexOf(q);
  if (at === 0) return 800 - n.length;
  if (at > 0) return (/[a-z0-9]/.test(n[at - 1]!) && !/[A-Z]/.test(name[at]!) ? 500 : 650) - n.length;
  let s = 300, i = -1;
  for (const ch of q) {
    const next = n.indexOf(ch, i + 1);
    if (next < 0) return -1;
    s -= Math.min(20, next - i - 1) * 3;
    i = next;
  }
  return s > 120 ? s - n.length : -1;
}

export function search(graph: Graph, text: string, limit = 40): string[] {
  const words = fold(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: { id: string; s: number }[] = [];
  const add = (id: string, name: string, where: string, bonus: number): void => {
    let total = bonus;
    for (const w of words) {
      const s = Math.max(score(name, w), words.length > 1 && fold(where).includes(w) ? 200 : -1);
      if (s < 0) return;
      total += s;
    }
    hits.push({ id, s: total / words.length });
  };
  for (const s of graph.symbols.values()) add(s.id, s.name.slice(s.name.endsWith(')') ? 0 : s.name.lastIndexOf('.') + 1), s.id, s.kind === 'member' ? -30 : 0);
  for (const r of graph.results.values()) add(r.file.path, r.file.path.split('/').pop()!, r.file.path, words[0]!.includes('.') ? 60 : -10);
  return hits.sort((a, b) => b.s - a.s || (a.id < b.id ? -1 : 1)).slice(0, limit).map((x) => x.id);
}
