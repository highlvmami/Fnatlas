import path from 'node:path';
import { relative } from './extract.ts';
import type { Edge, FileResult } from './model.ts';

/** HTML dosyasının çağırdığı betikler. Sayfadaki satır içi kod henüz çözülmez. */
export function linkHtml(file: string, text: string, roots: string[], has: (f: string) => boolean): FileResult {
  const edges: Edge[] = [];
  const live = text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  for (const m of live.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    const src = m[1]!.replace(/[?#].*$/, '');
    if (/^(?:[a-z]+:)?\/\//i.test(src)) continue;
    const to = src.startsWith('/') ? roots.map((r) => path.posix.join(r, src)).find(has) : (relative(file, './' + src, has) ?? undefined);
    if (to && !edges.some((e) => e.to === to)) edges.push({ from: file, to, kind: 'import', certain: true, reason: 'script-tag', line: live.slice(0, m.index).split('\n').length, count: 1 });
  }
  return { file: { path: file, lines: text.split('\n').length, analyzed: true, unresolved: 0 }, symbols: [], edges, bodyHash: '', props: [] };
}
