// Hız ölçümü. Kullanım: npm run bench -- <klasör> [kayıt sayısı]
// Klasöre yazılmaz: yalnızca git'in bildiği kod dosyaları geçici bir kopyaya alınır, gizli dosyalar kopyalanmaz.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCompiler7, Engine, isCode, listFiles, Store } from '../src/index.ts';

const src = path.resolve(process.argv[2] ?? '.');
const rounds = Number(process.argv[3] ?? 15);
const tmp = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-bench-'));
const work = path.join(tmp, 'repo');
const files = await listFiles(src);
for (const f of files) {
  mkdirSync(path.dirname(path.join(work, f)), { recursive: true });
  cpSync(path.join(src, f), path.join(work, f));
}
const db = path.join(tmp, 'x.db');
const median = (a: number[]): number => a.sort((x, y) => x - y)[a.length >> 1] ?? 0;
const opt = () => ({ createCompiler: createCompiler7, store: new Store(db) });
const t0 = performance.now();
let e = await Engine.open(work, opt());
const first = performance.now() - t0;
const edges = e.graph.allEdges();
const code = files.filter(isCode);
const lines = [...e.graph.results.values()].reduce((n, r) => n + r.file.lines, 0);
console.log(`${files.length} dosya (${code.length} kod), ${lines} satır, ${e.graph.symbols.size} sembol, ${edges.length} bağlantı (${edges.filter((x) => !x.certain).length} olası), ${[...e.graph.results.values()].reduce((n, r) => n + r.file.unresolved, 0)} çözülemeyen çağrı`);
console.log(`İlk tarama ${Math.round(first)} ms`);
const save: number[] = [], settle: number[] = [];
for (let i = 0; i < Math.min(rounds, code.length); i++) {
  const f = code[Math.floor((i * code.length) / Math.min(rounds, code.length))]!;
  const p = path.join(work, f);
  writeFileSync(p, readFileSync(p, 'utf8') + `\nfunction olcum${i}() { return ${i}; }\nolcum${i}();\n`);
  const t = performance.now();
  await e.apply([f]);
  save.push(performance.now() - t);
  const s = performance.now();
  while (e.settle(200).left);
  settle.push(performance.now() - s);
}
console.log(`Kayıttan etkiye: ortanca ${median(save).toFixed(0)} ms, en uzun ${Math.max(...save).toFixed(0)} ms; arka plan tamamlaması ortanca ${median(settle).toFixed(0)} ms`);
console.log(`Bellek (çözümleyici): ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
e.close();
const t1 = performance.now();
e = await Engine.open(work, opt());
console.log(`Yeniden açılış ${Math.round(performance.now() - t1)} ms`);
e.close();
rmSync(tmp, { recursive: true, force: true });
