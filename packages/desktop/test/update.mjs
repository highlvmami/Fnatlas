// Kurulum ve sürümden sürüme güncelleme denemesi: eski sürümü kurar, yenisini yerel adresten güncelletir, sonra kaldırır.
// Kullanım: node test/update.mjs <eski kurulum.exe> <yeni sürüm klasörü> <beklenen sürüm>
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { launch, sleep, until } from './drive.mjs';

const [old, dir, expected] = process.argv.slice(2);
const target = path.join(mkdtempSync(path.join(path.dirname(path.resolve(old)), 'kurulum-')), 'Fnatlas'), exe = path.join(target, 'Fnatlas.exe');
const version = () => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`], { encoding: 'utf8' }).trim();
const running = () => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process Fnatlas -ErrorAction SilentlyContinue | ? Path -eq '${exe}').Id -join ' '`], { encoding: 'utf8' }).trim();
const server = http.createServer((q, r) => {
  const f = path.join(dir, path.basename(decodeURIComponent(new URL(q.url, 'http://x').pathname)));
  if (!existsSync(f)) return void r.writeHead(404).end();
  const size = statSync(f).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
  const a = m ? Number(m[1]) : 0, b = m && m[2] ? Number(m[2]) : size - 1;
  r.writeHead(m ? 206 : 200, { 'content-length': b - a + 1, 'accept-ranges': 'bytes', ...(m ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) });
  createReadStream(f, { start: a, end: b }).pipe(r);
}).listen(0, '127.0.0.1');
await until('sunucu', () => server.address());
let ui;
try {
  assert.equal(spawnSync(path.resolve(old), ['/S', `/D=${target}`], { windowsVerbatimArguments: true }).status, 0);
  await until('kurulum', () => existsSync(exe));
  console.log(`✓ kuruldu: ${version()}`);
  // Yalnızca bu deneme kurulumunda güncelleme adresi yerel sunucuya çevrilir.
  const yml = path.join(target, 'resources/app-update.yml');
  assert.match(readFileSync(yml, 'utf8'), /provider: github/);
  writeFileSync(yml, `provider: generic\nurl: http://127.0.0.1:${server.address().port}\nupdaterCacheDirName: fnatlas-deneme\n`);
  ui = await launch({ exe, port: 9381 });
  await until('güncelleme düğmesi', () => ui.run(`[...document.querySelectorAll('#top .btn.main')].some(b => b.textContent.includes('güncelle'))`), 60000);
  console.log('✓ yeni sürüm açılışta bulundu ve indirildi');
  await ui.run(`document.querySelector('#top .btn.main').click()`).catch(() => {});
  await until('yeni sürüm', () => existsSync(exe) && version().startsWith(expected), 90000);
  console.log(`✓ güncellendi: ${version()}`);
  await until('yeniden açılma', running, 30000);
  console.log('✓ program kendiliğinden yeniden açıldı');
} finally {
  await sleep(1500);
  for (const id of running().split(' ').filter(Boolean)) spawnSync('taskkill', ['/PID', id, '/F']);
  await sleep(1000);
  const un = path.join(target, 'Uninstall Fnatlas.exe');
  if (existsSync(un)) spawnSync(un, ['/S', `_?=${target}`], { windowsVerbatimArguments: true });
  console.log(existsSync(exe) ? '✗ kaldırılamadı' : '✓ kaldırıldı');
  server.close();
}
process.exit(0);
