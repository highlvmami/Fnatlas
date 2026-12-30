// İki derleyici sürümünün aynı repoda bulduğu bağlantıları karşılaştırır. Kullanım: node compare.ts <klasör>
import { createCompiler6 } from '../src/compiler6.ts';
import { createCompiler7, Engine } from '../src/index.ts';

const get = async (createCompiler: typeof createCompiler6): Promise<Set<string>> => {
  const e = await Engine.open(process.argv[2]!, { createCompiler });
  const s = new Set(e.graph.allEdges().map((x) => `${x.certain ? 'kesin' : 'olası'} ${x.from} > ${x.to} (${x.line})`));
  e.close();
  return s;
};
const a = await get(createCompiler7), b = await get(createCompiler6);
const only = (x: Set<string>, y: Set<string>): string[] => [...x].filter((k) => !y.has(k));
console.log(`7.1: ${a.size}, 6.0: ${b.size}; yalnız 7.1: ${only(a, b).length}, yalnız 6.0: ${only(b, a).length}`);
for (const k of only(a, b).slice(0, 12)) console.log('  7.1 ' + k);
for (const k of only(b, a).slice(0, 12)) console.log('  6.0 ' + k);
