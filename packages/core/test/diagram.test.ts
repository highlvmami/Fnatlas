import { expect, test } from 'vitest';
import { diagram, mermaid, rows, svg } from '../src/diagram.ts';
import { Graph } from '../src/graph.ts';
import type { Edge } from '../src/model.ts';

const graph = (files: Record<string, string[]>, maybe: string[] = []): Graph => {
  const g = new Graph();
  for (const [path, to] of Object.entries(files))
    g.set({ file: { path, lines: 1, analyzed: !path.endsWith('.json'), unresolved: 0 }, symbols: [], bodyHash: '', props: [],
      edges: to.map((t): Edge => ({ from: path, to: t, kind: 'import', certain: !maybe.includes(path), reason: 'resolved', line: 1, count: 1 })) });
  return g;
};

test('klasörler sınır dolana kadar açılır, bağlantılar birleşir', () => {
  const g = graph({ 'src/ui/a.ts': ['src/api/c.ts'], 'src/ui/b.ts': ['src/api/c.ts'], 'src/api/c.ts': ['src/db/d.ts'], 'src/db/d.ts': [], 'src/db/d.test.ts': ['src/ui/a.ts'], 'package.json': [], 'tools/x.ts': [] }, ['src/api/c.ts']);
  const d = diagram(g, { title: 'örnek' });
  expect(d.parts.map((p) => [p.id, p.files])).toEqual([['src/api/', 1], ['src/db/', 1], ['src/ui/', 2], ['tools/', 1]]);
  expect(d.links).toEqual([{ from: 'src/ui/', to: 'src/api/', count: 2, certain: true }, { from: 'src/api/', to: 'src/db/', count: 1, certain: false }]);
  expect(rows(d).map((r) => r.map((p) => p.name))).toEqual([['src/ui'], ['src/api'], ['src/db'], ['tools']]);
  expect(diagram(g, { title: 'örnek', parts: 2 }).parts.map((p) => p.id)).toEqual(['src/', 'tools/']);
  expect(diagram(g, { title: 'örnek', tests: true }).links).toHaveLength(3);
  expect(diagram(g, { title: 'örnek', links: 1 }).hidden).toBe(1);
});
test('döngü şemayı bozmaz, adlar kaçırılır', () => {
  const d = diagram(graph({ 'a"<b>/x.ts': ['c/y.ts'], 'c/y.ts': ['a"<b>/x.ts'] }), { title: '<script>' }), files = (n: number): string => `${n} dosya`;
  expect(rows(d).flat()).toHaveLength(2);
  const m = mermaid(d, files), s = svg(d, { files, hidden: files });
  expect(m).toContain('["a#34;#60;b#62;<br/>1 dosya"]');
  expect(s).not.toMatch(/<script>|<b>/);
  expect(s.match(/marker-end/g)).toHaveLength(2);
});
