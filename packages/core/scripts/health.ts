// Gerçek bir repoda sağlık sorgularının sonucu ve süresi. Kullanım: node packages/core/scripts/health.ts <klasör>
import path from 'node:path';
import { churn, createCompiler7, cycles, Engine, risk, testedBy, unused } from '../src/index.ts';

const root = path.resolve(process.argv[2] ?? '.'), max = Number(process.argv[3] ?? 15);
const e = await Engine.open(root, { createCompiler: createCompiler7 });
const timed = async <T>(name: string, f: () => T | Promise<T>): Promise<T> => {
  const t = performance.now(), r = await f();
  console.log(`\n${name} (${Math.round(performance.now() - t)} ms)`);
  return r;
};
const u = await timed('Kullanılmayan', () => unused(root, e.graph, (f) => e.source(f)));
console.log(u.length, 'öneri');
for (const x of u.slice(0, max)) console.log(' ', x.why.padEnd(5), x.id, x.lines);
const c = await timed('Döngüler', () => cycles(e.graph));
for (const x of c) console.log(' ', x.files.length, 'dosya:', x.loop.join(' → '));
const t = await timed('Testten ulaşılan', () => testedBy(e.graph));
console.log(' ', [...e.graph.symbols.keys()].filter((s) => t.has(s)).length, '/', e.graph.symbols.size);
console.log(' ', 'en karmaşık:', [...e.graph.symbols.values()].sort((a, b) => (b.complexity ?? 0) - (a.complexity ?? 0)).slice(0, 3).map((s) => `${s.id} ${s.complexity}`).join(', '));
console.log(' ', 'en sık değişen:', Object.entries(await churn(root)).sort((a, b) => b[1] - a[1]).slice(0, 3).join(' | '));
const r = await timed('Risk', () => risk(e));
console.log(' ', r.level, r.why.join(','), '| dosya', r.files.length, '| değişen', r.changed.length, '| etkilenen', r.items.filter((i) => i.depth).length, '| testsiz', r.untested.length, '| test', r.tests.length);
for (const b of r.broken.slice(0, max)) console.log('  kırık', b.certain ? 'kesin' : 'olası', b.reason, `${b.id}:${b.line}`, '→', b.target);
e.close();
