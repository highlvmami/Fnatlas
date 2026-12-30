// Elle yazılmış beklenen bağlantılarla karşılaştırır. Kullanım: npm run accuracy [-- --ts6] [-- --ayrinti]
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createCompiler6 } from '../src/compiler6.ts';
import { createCompiler7, Engine } from '../src/index.ts';

const root = path.resolve(import.meta.dirname, '../../../fixtures');
export interface Score { name: string; expected: number; found: number; missed: string[]; wrong: string[]; certainRight: number; certain: number; possibleRight: number; possible: number }

export async function measure(createCompiler = createCompiler7 as typeof createCompiler6): Promise<Score[]> {
  const out: Score[] = [];
  for (const name of readdirSync(root)) {
    const truth = new Map<string, boolean>();
    for (const l of readFileSync(path.join(root, name, 'expected.txt'), 'utf8').split(/\r?\n/)) {
      const m = /^(.+?) (->|~>) (.+)$/.exec(l);
      if (m) truth.set(`${m[1]} > ${m[3]}`, m[2] === '->');
    }
    const e = await Engine.open(path.join(root, name), { createCompiler, exclude: ['expected.txt'] });
    const got = new Map(e.graph.allEdges().map((x) => [`${x.from} > ${x.to}`, x]));
    e.close();
    const s: Score = { name, expected: truth.size, found: 0, missed: [], wrong: [], certainRight: 0, certain: 0, possibleRight: 0, possible: 0 };
    for (const [k, x] of got) {
      const t = truth.get(k);
      // Olası denmesi gerekeni kesin diye göstermek de yanlıştır.
      const right = x.certain ? t === true : t !== undefined;
      if (x.certain) (s.certain++, (s.certainRight += +right));
      else (s.possible++, (s.possibleRight += +right));
      if (!right) s.wrong.push(`${x.certain ? 'kesin' : 'olası'} ${k} (${x.kind}, ${x.reason}, satır ${x.line})`);
    }
    for (const [k, c] of truth) got.has(k) ? s.found++ : s.missed.push(`${c ? 'kesin' : 'olası'} ${k}`);
    out.push(s);
  }
  return out;
}

if (import.meta.main) {
  const six = process.argv.includes('--ts6');
  const scores = await measure(six ? createCompiler6 : undefined);
  const sum = (f: (s: Score) => number): number => scores.reduce((n, s) => n + f(s), 0);
  const pct = (a: number, b: number): string => (b ? `%${((100 * a) / b).toFixed(1)}` : '-');
  for (const s of scores) {
    console.log(`${s.name.padEnd(14)} bulunan ${s.found}/${s.expected}  kaçırılan ${s.missed.length}  yanlış ${s.wrong.length}`);
    if (process.argv.includes('--ayrinti')) for (const x of [...s.missed.map((m) => '  - ' + m), ...s.wrong.map((w) => '  + ' + w)]) console.log(x);
  }
  console.log(`\nTypeScript ${six ? '6.0' : '7.1'}: ${scores.length} proje, ${sum((s) => s.expected)} bağlantı`);
  console.log(`Bulunan   ${sum((s) => s.found)}/${sum((s) => s.expected)} ${pct(sum((s) => s.found), sum((s) => s.expected))}`);
  console.log(`Kesin doğru ${sum((s) => s.certainRight)}/${sum((s) => s.certain)} ${pct(sum((s) => s.certainRight), sum((s) => s.certain))}`);
  console.log(`Olası doğru ${sum((s) => s.possibleRight)}/${sum((s) => s.possible)} ${pct(sum((s) => s.possibleRight), sum((s) => s.possible))}`);
}
