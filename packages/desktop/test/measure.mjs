// Gerçek uygulamada hız ölçümü. Kullanım: node test/measure.mjs <klasör|--uret=2000> [--exe=yol]
// Ölçülen klasöre yazılmaz; git'in bildiği dosyalar geçici kopyaya alınır, gizli dosyalar kopyalanmaz.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isCode, listFiles } from '../../core/src/files.ts';
import { launch, sleep, until } from './drive.mjs';

const arg = process.argv[2], exe = process.argv.find((a) => a.startsWith('--exe='))?.slice(6), port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 9371);
const tmp = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-olcum-')), repo = path.join(tmp, 'repo');
const made = /^--uret=(\d+)$/.exec(arg);
if (made) generate(Number(made[1]));
else
  for (const f of await listFiles(path.resolve(arg))) {
    mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    cpSync(path.join(arg, f), path.join(repo, f));
  }
/** Dosyanın kendi dilinde yeni bir işlev. */
function added(f, i) {
  if (f.endsWith('.cs')) return `\ninternal static class Olcum${i} { public static int Al() => ${i}; }\n`;
  if (f.endsWith('.py')) return `\n\ndef olcum${i}():\n    return ${i}\n`;
  if (f.endsWith('.go')) return `\nfunc olcum${i}() int { return ${i} }\n`;
  return `\nfunction olcum${i}() { return ${i}; }\nolcum${i}();\n`;
}
/** Katmanlı, birbirini çağıran modüller. */
function generate(n) {
  for (let i = 0; i < n; i++) {
    const at = (k) => `m${Math.floor(k / 100)}/d${Math.floor((k % 100) / 10)}/f${k}.ts`;
    const deps = [i + 1, i + 7, i * 2 + 1].filter((k) => k > i && k < n).slice(0, 3);
    const rel = (k) => { const r = path.posix.relative(path.posix.dirname(at(i)), at(k)); return r.startsWith('.') ? r : './' + r; };
    let s = deps.map((k) => `import { fn${k}_0, fn${k}_1, type Tip${k} } from '${rel(k)}';`).join('\n') + `\nexport interface Tip${i} { id: number; ad: string }\n`;
    for (let j = 0; j < 8; j++) s += `export function fn${i}_${j}(x: number): number {\n  const y = x * ${j + 1};\n  ${j ? `if (y > 10) return fn${i}_${j - 1}(y - 1);` : ''}\n  return y${deps.map((k) => ` + fn${k}_${j % 2}(y)`).join('')};\n}\n`;
    mkdirSync(path.dirname(path.join(repo, at(i))), { recursive: true });
    writeFileSync(path.join(repo, at(i)), s);
  }
}
const pick = (a, q) => Math.round([...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))]);
/** Görev Yöneticisi'nin gösterdiği ölçü (özel çalışma kümesi), derleyici dahil bütün süreçler. */
const memory = () => {
  const out = execFileSync('powershell', ['-NoProfile', '-Command', `$a=Get-CimInstance Win32_Process; $ids=@(${ui.app.pid}); do { $n=$ids.Count; $ids=@($ids + ($a | ? { $ids -contains $_.ParentProcessId }).ProcessId | select -Unique) } while ($ids.Count -gt $n); Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | ? { $ids -contains $_.IDProcess } | % { "$($_.Name)=$([math]::Round($_.WorkingSetPrivate/1MB))" }`], { encoding: 'utf8' }).trim().split(/\r?\n/);
  return `${out.reduce((n, l) => n + Number(l.split('=')[1]), 0)} MB (${out.join(', ')})`;
};
let ui;
try {
  const t0 = Date.now();
  ui = await launch({ args: [repo], port, exe });
  console.log(`pencere ${Date.now() - t0} ms`);
  await ui.ready();
  console.log(`${path.basename(arg)}: ${await ui.run(`document.querySelector('#status').innerText.split('\\n')[0]`)}`);
  console.log(`açılıştan haritaya (ilk tarama dahil) ${Date.now() - t0} ms`);
  await sleep(1500);
  const files = (await listFiles(repo)).filter(isCode), lat = [], calc = [], wait = [], paint = [];
  await ui.run(`document.addEventListener('x', () => {}); __fnatlas.map.onDrawn = () => { const s = __fnatlas.shown(); if (s?.impact && window.__last !== s.impact.id) { window.__last = s.impact.id; window.__at = performance.timeOrigin + performance.now(); window.__ms = s.impact.ms; window.__end = s.impact.time; } }`);
  const rounds = 20;
  for (let i = 0; i < rounds; i++) {
    const f = files[Math.floor((i * files.length) / rounds)], p = path.join(repo, f);
    const before = await ui.run('window.__last ?? null');
    const text = readFileSync(p, 'utf8') + added(f, i);
    const t = performance.timeOrigin + performance.now();
    writeFileSync(p, text);
    await until('yanma', async () => (await ui.run('window.__last ?? null')) !== before);
    lat.push((await ui.run('window.__at')) - t);
    calc.push(await ui.run('window.__ms'));
    const end = await ui.run('window.__end');
    wait.push(end - calc.at(-1) - t);
    paint.push((await ui.run('window.__at')) - end);
    await sleep(300 + (i * 397) % 1100); // kimi kayıt arka plan işinin ortasına denk gelsin
  }
  console.log(`kayıttan yanmaya: ortanca ${pick(lat, 0.5)} ms, %95 ${pick(lat, 0.95)} ms (fark edilip başlamasına ${pick(wait, 0.5)}, hesap ${pick(calc, 0.5)}, ekrana çizilmesi ${pick(paint, 0.5)})`);
  if (process.argv.includes('--ayrinti')) console.log(lat.map((l, k) => `${Math.round(l)}/${calc[k]}`).join(' '));
  const fps = await ui.run(`(async () => { const m = __fnatlas.map; __fnatlas.select(null); m.fit(false); const wait = () => new Promise(r => requestAnimationFrame(r)); const f = [], cost = []; const t = performance.now(); let i = 0; while (performance.now() - t < 5000) { const a = performance.now(); i++; if (i % 200 < 100) m.zoom(1.025); else m.zoom(1 / 1.025); m.pan(Math.sin(i / 20) * 14, Math.cos(i / 25) * 10); m.draw(performance.now()); cost.push(performance.now() - a); f.push(await wait()); } const gaps = f.slice(1).map((x, k) => x - f[k]).sort((a, b) => a - b); cost.sort((a, b) => a - b); return { gap: gaps[gaps.length >> 1], gap95: gaps[Math.floor(gaps.length * .95)], cost: cost[cost.length >> 1], cost95: cost[Math.floor(cost.length * .95)] }; })()`);
  console.log(`gezinme: ortanca ${(1000 / fps.gap).toFixed(0)} kare/sn, %95 kare aralığı ${fps.gap95.toFixed(1)} ms; çizim işi ortanca ${fps.cost.toFixed(1)} ms, %95 ${fps.cost95.toFixed(1)} ms`);
  console.log(`bellek, bütün süreçler: ${memory()}`);
  // Tek ölçüm bilgisayarın o anki yüküne göre çok oynadığı için beş kez açılır.
  const data = ui.data, reopen = [], win = [];
  for (let i = 0; i < 5; i++) {
    await ui.close(true);
    const t1 = Date.now();
    ui = await launch({ args: [repo], port, exe, data });
    win.push(Date.now() - t1);
    await ui.ready();
    reopen.push(Date.now() - t1);
  }
  console.log(`değişmemiş repoyla yeniden açılış (pencere dahil): ortanca ${pick(reopen, 0.5)} ms, hepsi ${reopen.join(' ')} (pencere ${win.join(' ')})`);
  if (ui.errors.length) console.log('hatalar', ui.errors);
} finally {
  await ui?.close();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}
