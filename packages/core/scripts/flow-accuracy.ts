// Elle yazılmış yollarla (rota, istek, düğme, tablo, uyarı…) karşılaştırır. Kullanım: npm run accuracy:yol
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createCompiler7, Engine } from '../src/index.ts';

const root = path.resolve(import.meta.dirname, '../../../fixtures/yol');
export interface FlowScore { expected: number; found: number; missed: string[]; wrong: string[] }

export async function measureFlow(): Promise<FlowScore> {
  const truth = new Set(readFileSync(path.join(root, 'beklenen-yol.txt'), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#')));
  const e = await Engine.open(root, { createCompiler: createCompiler7, exclude: ['expected.txt', 'beklenen-yol.txt'] });
  const r = e.graph.flow().report(), got = new Set<string>();
  const to = (c: boolean): string => (c ? '=>' : '~>');
  for (const x of r.routes) {
    got.add(`rota ${x.key} ${to(x.certain)} ${x.handler?.id}`);
    for (const t of x.tables) got.add(`tablo ${x.key} ${to(t.certain)} ${t.mode} ${t.name}`);
  }
  for (const q of r.requests) for (const x of q.routes) got.add(`istek ${q.id} ${to(x.certain)} ${x.key}`);
  for (const b of r.buttons) for (const i of b.requests) for (const x of r.requests[i]!.routes) got.add(`dugme ${b.label} ${to(x.certain)} ${x.key}`);
  for (const w of r.warnings) got.add(`uyari ${w.kind} ${to(w.certain)} ${w.what}${w.kind === 'loop' ? ' ' + w.id : ''}`);
  for (const v of r.env) for (const u of v.uses) got.add(`ortam ${v.name} => ${u.id}`);
  for (const c of e.graph.flow().column('users', 'role')) got.add(`sutun users.role ${to(c.certain)} ${c.mode} ${c.id}`);
  e.close();
  return { expected: truth.size, found: [...truth].filter((x) => got.has(x)).length, missed: [...truth].filter((x) => !got.has(x)), wrong: [...got].filter((x) => !truth.has(x)) };
}
if (import.meta.main) {
  const s = await measureFlow();
  console.log(`yol takibi: bulunan ${s.found}/${s.expected}, kaçırılan ${s.missed.length}, yanlış ${s.wrong.length}`);
  for (const m of s.missed) console.log('  - ' + m);
  for (const w of s.wrong) console.log('  + ' + w);
}
