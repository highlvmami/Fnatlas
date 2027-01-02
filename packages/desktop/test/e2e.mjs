// Gerçek uygulamayı görünmeden açar ve ana özellikleri dener. Kullanım: npm run test:e2e
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { browse, launch, sleep, until } from './drive.mjs';

const work = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-repo-')), repo = path.join(work, 'deneme');
cpSync(path.resolve(import.meta.dirname, '../../../fixtures/express'), repo, { recursive: true });
writeFileSync(path.join(repo, '.env'), 'GIZLI_ANAHTAR=cok-gizli');
writeFileSync(path.join(repo, '.gitignore'), '.env\nnode_modules/\n');
writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'deneme', main: 'server.js', type: 'module', scripts: { test: 'node --test' } }));
writeFileSync(path.join(repo, 'posts.test.js'), `import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\nimport { findSession } from './models/session.js';\ntest('oturum', () => { writeFileSync('calisti.txt', 'x'); if (typeof findSession !== 'function') throw new Error('yok'); });\n`);
mkdirSync(path.join(repo, 'node_modules/better-sqlite3'), { recursive: true });
writeFileSync(path.join(repo, 'node_modules/better-sqlite3/package.json'), '{"name":"better-sqlite3","main":"index.js"}');
writeFileSync(path.join(repo, 'node_modules/better-sqlite3/index.js'), 'module.exports = class { prepare() { return {}; } };');
const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=deneme', '-c', 'user.email=deneme@example.com', '-c', 'core.autocrlf=false', ...a], { stdio: 'pipe' });
git('init', '-q');
git('add', '-A');
git('commit', '-qm', 'ilk');
let ui, failedCount = 0;
const text = (sel) => ui.run(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ''`);
async function step(name, fn) {
  try {
    await fn();
    console.log('✓ ' + name);
  } catch (e) {
    failedCount++;
    console.log(`✗ ${name}\n  ${e.message}`);
  }
}
const only = process.argv[2]; // --temel, --gecmis, --harita, --coklu, --diller ya da hepsi
try {
  if (!only || only === '--temel') {
  ui = await launch();
  await step('karşılama ekranı', async () => until('başlık', async () => (await text('.welcome')).includes('Klasör aç')));
  await ui.close();
  ui = await launch({ args: [repo] });
  await step('repo açılır, .env haritada yok', async () => {
    await ui.ready();
    const files = await ui.run('[...__fnatlas.graph().results.keys()]');
    assert.ok(files.includes('server.js'));
    assert.ok(!files.some((f) => f.includes('.env')));
    assert.equal(await ui.run(`fnatlas.invoke('source', '.env')`), null);
    assert.equal(await ui.run(`fnatlas.invoke('source', '../../x.js')`), null);
  });
  await step('Ctrl K ile arama ve seçme', async () => {
    await ui.key('k', 75, 2);
    await ui.type('creatpost');
    await until('sonuç', () => ui.run(`document.querySelectorAll('#results .opt').length`));
    await ui.key('Enter', 13);
    await until('panel', async () => (await text('#panel h2')) === 'createPost');
    assert.match(await text('#panel'), /Kullananlar\s+1/);
    await until('kod', async () => (await text('#panel .code')).includes('createPost'));
  });
  await step('"Neden bağlı?" kanıt satırını gösterir', async () => {
    await ui.run(`document.querySelector('#panel .why').click()`);
    await until('kanıt', async () => /createPost\(/.test(await text('#panel .proof pre')));
    assert.match(await text('#panel .proof'), /Kesin/);
  });
  await step('kaydedince etki yanar ve geçmişe yazılır', async () => {
    const f = path.join(repo, 'models/session.js');
    writeFileSync(f, readFileSync(f, 'utf8').replace('id = ?', 'token = ?'));
    await until('etki', async () => (await text('#impact')).includes('findSession'));
    const ids = await ui.run('__fnatlas.shown().items.map(i => i.id)');
    assert.ok(ids.includes('middleware.js#requireAuth'), ids.join());
    assert.match(await text('#impact .hist'), /session\.js/);
  });
  await step('yorum değişikliği yanmaz', async () => {
    const f = path.join(repo, 'models/posts.js');
    writeFileSync(f, '// yalnızca yorum\n' + readFileSync(f, 'utf8'));
    await sleep(900);
    assert.equal(await ui.run(`document.querySelectorAll('#impact .hist > .row').length`), 1);
  });
  await step('iki yer arasındaki yol', async () => {
    await ui.run(`__fnatlas.findPath('routes/posts.js', 'db.js#db')`);
    await until('yol', async () => (await ui.run(`document.querySelectorAll('#panel .step').length`)) >= 2);
  });
  await step('"Değişse ne etkilenir?"', async () => {
    await ui.run(`__fnatlas.whatIf('db.js')`);
    assert.match(await text('#impact .sum'), /değişseydi/);
    assert.ok((await ui.run('__fnatlas.shown().items.length')) > 1);
  });
  await step('commit riski: değişen, etkilenen ve kırılan çağrılar', async () => {
    await ui.key('3', 51, 2);
    await until('risk', async () => /risk/i.test(await text('#impact .level')));
    const f = path.join(repo, 'models/session.js');
    writeFileSync(f, readFileSync(f, 'utf8').replace('(cookie) =>', '(cookie, zorunlu) =>'));
    await until('kırılan çağrı', async () => /Kırılan çağrılar/.test(await text('#impact')));
    assert.match(await text('#impact .level'), /Orta risk/);
    assert.match(await text('#impact'), /en az 2 gerekiyor/);
  });
  await step('testler yalnızca düğmeyle çalışır', async () => {
    assert.ok(!existsSync(path.join(repo, 'calisti.txt')));
    await ui.run(`document.querySelector('#impact .run button').click()`);
    await until('test sonucu', async () => /Testler (geçti|başarısız)/.test(await text('#impact .tests')));
    assert.match(await text('#impact .tests'), /Testler geçti/);
    assert.ok(existsSync(path.join(repo, 'calisti.txt')));
    await ui.run(`document.querySelector('#impact .tests .flat').click()`);
  });
  await step('sağlık sekmesi', async () => {
    await ui.key('4', 52, 2);
    await until('sonuç', async () => /Kullanılmıyor görün/.test(await text('#impact')) && !(await ui.run(`!!document.querySelector('#impact .body progress')`)));
    assert.match(await text('#impact'), /Döngüsel içe aktarma/);
  });
  await step('renk katmanları', async () => {
    for (const v of ['churn', 'complexity', 'tests', 'none']) {
      await ui.run(`(() => { const s = document.querySelector('#layers select'); s.value = '${v}'; s.dispatchEvent(new Event('change')); })()`);
      if (v !== 'none') await until(v, () => ui.run(`document.querySelectorAll('#layers .keys i').length >= 2`));
    }
  });
  await step('klavyeyle kutudan kutuya, geri dönme ve bölüm değiştirme', async () => {
    await ui.run(`__fnatlas.goTo('server.js'); document.querySelector('#over').focus()`);
    await ui.key('ArrowRight', 39);
    const next = await ui.run('__fnatlas.selected()');
    assert.notEqual(next, 'server.js');
    await ui.key('Backspace', 8);
    await ui.key('Enter', 13);
    assert.ok(await ui.run('__fnatlas.selected()'));
    await ui.run(`__fnatlas.goTo('db.js')`);
    await ui.key('ArrowLeft', 37, 1);
    assert.notEqual(await ui.run('__fnatlas.selected()'), 'db.js');
    await ui.key('F6', 117);
    assert.ok(await ui.run(`document.querySelector('#panel').contains(document.activeElement)`));
  });
  await step('ayarlarda arama ve İngilizce arayüz', async () => {
    await ui.key(',', 188, 2);
    await ui.type('terminal');
    await until('süzme', async () => (await ui.run(`[...document.querySelectorAll('#settings .set')].filter(x => x.offsetParent).length`)) === 1);
    const set = (key, value) => ui.run(`(() => { const s = document.querySelector('#settings [data-key="${key}"]'); s.value = '${value}'; s.dispatchEvent(new Event('change')); })()`);
    await set('language', 'en');
    await until('English', async () => (await text('#settings h2')) === 'Settings');
    await ui.ready();
    assert.match(await text('#impact .tabs'), /Commit risk/);
    await set('language', 'tr');
    await until('Türkçe', async () => (await text('#settings h2')) === 'Ayarlar');
    await ui.ready();
    await ui.run(`document.querySelector('#settings').close()`);
  });
  await step('tema ayarı uygulanır ve saklanır', async () => {
    await ui.run(`document.querySelector('[aria-label="Ayarlar"]').click()`);
    for (const theme of ['light', 'dark']) {
      await ui.run(`(() => { const s = document.querySelector('#settings [data-key="theme"]'); s.value = '${theme}'; s.dispatchEvent(new Event('change')); })()`);
      await until(theme, () => ui.run(`document.documentElement.dataset.theme === '${theme}'`));
    }
    assert.equal(JSON.parse(readFileSync(path.join(ui.data, 'settings.json'), 'utf8')).theme, 'dark');
    await ui.run(`document.querySelector('#settings').close()`);
  });
  await step('geçersiz istekler reddedilir', async () => {
    assert.match(await ui.run(`fnatlas.invoke('constructor').then(() => 'geçti', e => e.message)`), /geçersiz istek/);
    assert.equal(await ui.run(`fnatlas.invoke('openInEditor', '../../../Windows/win.ini', 1)`), false);
    assert.equal(await ui.run(`typeof require + typeof process`), 'undefinedundefined');
  });
  await step('hata çıktısı haritada sırayla yanar', async () => {
    const trace = `Error: yok\n    at findSession (${path.join(repo, 'models/session.js')}:4:9)\n    at requireAuth (${path.join(repo, 'middleware.js')}:5:3)\n    at Layer.handle (${path.join(repo, 'node_modules/express/lib/router/layer.js')}:95:5)`;
    await ui.run(`(() => { const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(trace)}); document.querySelector('#over').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); })()`);
    const rows = await ui.run(`[...document.querySelectorAll('#impact .frame b')].map(x => x.innerText)`);
    assert.deepEqual(rows, ['findSession', 'requireAuth']);
    assert.match(await text('#impact'), /1 satır atlandı/);
    await ui.run(`document.querySelector('#impact .bar .flat').click()`);
  });
  await step('odak görünümü', async () => {
    await ui.run(`__fnatlas.goTo('middleware.js#requireAuth'); __fnatlas.setFocus(1)`);
    const near = await ui.run(`__fnatlas.map.focus.near.size`), all = await ui.run(`__fnatlas.map.layout.boxes.length`);
    assert.ok(near > 1 && near < all, `${near}/${all}`);
    await ui.run(`__fnatlas.setFocus(0)`);
    assert.equal(await ui.run(`__fnatlas.map.focus`), null);
  });
  await step('kontrol listesi işaretlenir', async () => {
    await ui.run(`__fnatlas.whatIf('db.js')`);
    await ui.run(`document.querySelector('#impact .check input').click()`);
    assert.match(await text('#impact .checked'), /yerden 1 tanesine bakıldı/);
  });
  await step('bağlantı gizlenir, elle eklenir', async () => {
    const uses = () => ui.run(`__fnatlas.graph().uses('middleware.js#requireAuth').map(e => e.to + ' ' + e.reason)`);
    await ui.run(`__fnatlas.goTo('middleware.js#requireAuth')`);
    await ui.run(`(() => { const i = [...document.querySelectorAll('#panel .item')].find(x => x.innerText.includes('findSession')); i.querySelector('.why').click(); [...i.querySelectorAll('.proof .text')].at(-1).click(); })()`);
    assert.ok(!(await uses()).some((x) => x.startsWith('models/session.js#findSession')));
    assert.match(await text('#panel'), /Gizlenen bağlantılar/);
    await ui.run(`__fnatlas.startLink('middleware.js#requireAuth')`);
    await ui.type('createPost');
    await ui.key('Enter', 13);
    await until('elle bağlantı', async () => (await uses()).some((x) => /createPost manual/.test(x)));
    assert.match(await text('#panel'), /elle/);
  });
  await step('hazır lcov raporu', async () => {
    mkdirSync(path.join(repo, 'coverage'), { recursive: true });
    writeFileSync(path.join(repo, 'coverage/lcov.info'), 'SF:middleware.js\nDA:1,1\nDA:4,1\nDA:5,0\nend_of_record\n');
    await ui.run(`(() => { const s = document.querySelector('#layers select'); s.value = 'coverage'; s.dispatchEvent(new Event('change')); })()`);
    await until('rapor', async () => /rapor:/.test(await text('#layers')));
    await until('oran', async () => /testte çalışmış/.test(await text('#panel .facts')));
  });
  await step('mini pencere son kaydı gösterir', async () => {
    await ui.run(`fnatlas.invoke('mini')`);
    const mini = (x) => ui.other('mini.html', x);
    await until('mini', async () => /etkilenen/.test((await mini('document.body.innerText')) ?? ''));
    const f = path.join(repo, 'models/posts.js');
    writeFileSync(f, readFileSync(f, 'utf8').replace(/return /, 'return void 0 ?? '));
    await until('yeni kayıt', async () => /posts\.js/.test(await mini(`document.querySelector('#bar b').innerText`)));
    await mini(`document.querySelector('#list .row').click()`);
    await until('ana pencerede seçim', async () => (await ui.run('__fnatlas.selected()')) !== 'middleware.js#requireAuth');
    assert.match(await mini(`fnatlas.invoke('saveSettings', {}).then(() => 'geçti', e => e.message)`), /geçersiz istek/);
    await ui.run(`fnatlas.invoke('mini')`);
    await until('kapandı', async () => (await mini('1')) === undefined);
  });
  await ui.run(`__fnatlas.goTo('server.js')`);
  await sleep(2300);
  const camera = await ui.run('__fnatlas.map.camera');
  const data = ui.data;
  await ui.close(true);
  await step('yeniden açılışta geçmiş ve son repolar durur', async () => {
    ui = await launch({ data });
    await until('son açılan', async () => (await text('.welcome')).includes('deneme'));
    await ui.run(`document.querySelector('.recent button').click()`);
    await ui.ready();
    assert.match(await text('#impact .hist'), /session\.js/);
  });
  await step('kaldığı yerden sürer', async () => {
    assert.equal(await ui.run('__fnatlas.selected()'), 'server.js');
    const now = await ui.run('__fnatlas.map.camera');
    assert.ok(Math.abs(now.x - camera.x) < 2 && Math.abs(now.z - camera.z) < 0.01, JSON.stringify([camera, now]));
    await until("commit'lenmemiş", async () => /Commit'lenmemiş/.test(await text('#impact')));
    assert.match(await text('#impact'), /Son baktığın/);
    assert.equal((await ui.run('__fnatlas.fixes()')).length, 2);
  });
  await step('yollar: adres, düğme, tablo ve sütun', async () => {
    await ui.close();
    const web = path.join(work, 'yol');
    cpSync(path.resolve(import.meta.dirname, '../../../fixtures/yol'), web, { recursive: true });
    ui = await launch({ args: [web] });
    await ui.ready();
    await ui.key('2', 50, 2);
    await until('adresler', async () => /DELETE \/api\/posts\/:id/.test(await text('#side')));
    await ui.run(`[...document.querySelectorAll('#side .row')].find(x => x.innerText.startsWith('DELETE /api/posts/:id\\n')).click()`);
    const steps = await ui.run(`[...document.querySelectorAll('#panel .step b')].map(x => x.innerText)`);
    assert.deepEqual(steps, ['Sil', 'DELETE /api/posts/…', 'DELETE /api/posts/:id', 'sayac', 'girisGerekli', 'deletePost', 'posts']);
    await ui.run(`document.querySelector('#panel .step.s-table .row').click()`);
    await until('tablo', async () => /createPost/.test(await text('#panel')));
    await ui.run(`[...document.querySelectorAll('#panel .chips button')].find(x => x.innerText === 'text').click()`);
    await until('sütun', async () => /posts\.text/.test(await text('#panel h2')));
    assert.ok(!/deletePost/.test(await text('#panel')));
  });
  await step('yollar: uyarılar ve ortam değişkenleri', async () => {
    await ui.run(`document.querySelectorAll('.seg button')[2].click()`);
    const all = await text('#side');
    for (const x of ['PATCH /api/admin/users/:id/role', 'POST /api/reports/…', 'GET /api/posts/:id', 'createPost']) assert.ok(all.includes(x), x);
    await ui.run(`document.querySelectorAll('.seg button')[3].click()`);
    assert.match(await text('#side'), /DB_PATH/);
  });
  await step('adres değişince eski adrese istek atan uyarılır', async () => {
    const f = path.join(work, 'yol/routes/admin.js');
    writeFileSync(f, readFileSync(f, 'utf8').replace("'/users/:id/role'", "'/users/:id/rol'"));
    await until('uyarı', async () => { await ui.run(`__fnatlas.openTab('impact')`); return /PATCH \/api\/admin\/users\/…\/role isteğinin sunucudaki karşılığı kalmadı/.test(await text('#side')); });
  });
  }
  if (!only || only === '--gecmis') {
    const kod = path.join(work, 'gecmis'), g = (...a) => execFileSync('git', ['-C', kod, '-c', 'user.name=deneme', '-c', 'user.email=deneme@example.com', '-c', 'core.autocrlf=false', ...a], { stdio: 'pipe' });
    const yaz = (f, s) => (mkdirSync(path.dirname(path.join(kod, f)), { recursive: true }), writeFileSync(path.join(kod, f), s));
    const topla = (ad, ek = 0) => `export function ${ad}(liste, oran) {\n  let toplam = ${ek};\n  for (const deger of liste) {\n    if (deger < 0) continue;\n    const vergi = deger * oran;\n    toplam += deger + vergi;\n    if (toplam > 1000) {\n      toplam = Math.min(toplam, 5000);\n    }\n  }\n  return Math.round(toplam * 100) / 100;\n}\n`;
    mkdirSync(kod);
    g('init', '-q');
    const kaydet = (ad) => (g('add', '-A'), g('commit', '-qm', ad));
    yaz('package.json', JSON.stringify({ name: 'gecmis', type: 'module', dependencies: { bos: '1.0.0' } }));
    yaz('src/db/sorgu.js', topla('sorgu'));
    kaydet('ilk sorgu');
    for (const i of [1, 2, 3]) {
      yaz('src/db/sorgu.js', topla('sorgu', i));
      yaz('src/ui/ekran.js', `// TODO: böl\n${topla('ekran', i)}`);
      if (i === 2) yaz('src/eski.js', 'export const eski = 1;\n');
      if (i === 3) rmSync(path.join(kod, 'src/eski.js'));
      kaydet(`adım ${i}`);
    }
    yaz('fnatlas.rules.json', JSON.stringify({ rules: [{ name: 'Arayüz veritabanına erişemez', from: 'src/ui/**', to: 'src/db/**' }] }));
    await ui?.close();
    ui = await launch({ args: [kod] });
    await ui.ready();
    const ac = (ad) => ui.run(`[...document.querySelectorAll('.sect.fold button')].find(x => x.innerText.startsWith('${ad}') && x.getAttribute('aria-expanded') === 'false')?.click()`);
    await step('sağlık: puan, kopya kod, paketler, TODO', async () => {
      await ui.key('4', 52, 2);
      await until('puan', async () => /\/ 100/.test(await text('#side')));
      for (const x of ['Kopyalanmış kod', 'npm paketleri', 'TODO ve FIXME']) await ac(x);
      const all = await text('#side');
      for (const x of [/12 satır, 2 yerde\s+benzer/, /bos/, /Kullanılmıyor görünen/, /böl/, /uyuluyor/]) assert.match(all, x);
    });
    await step('geçmiş puanlar ayrı süreçte hesaplanır, aynı commit aynı puanı alır', async () => {
      await until('düğme', () => ui.run(`[...document.querySelectorAll('.run button')].some(x => /Geçmiş puanları/.test(x.innerText))`));
      await ui.run(`[...document.querySelectorAll('.run button')].find(x => /Geçmiş puanları/.test(x.innerText)).click()`);
      await until('grafik', () => ui.run(`document.querySelectorAll('.chart .dot').length === 4 && !document.querySelector('.run')`), 60000);
      const [son, simdi] = await ui.run(`[__fnatlas.scores().at(-1).score, __fnatlas.audit().score]`);
      assert.deepEqual(son, simdi);
    });
    await step('kaydederken bozulan mimari kural uyarılır', async () => {
      yaz('src/ui/ekran.js', `import { sorgu } from '../db/sorgu.js';\n${topla('ekran', 3)}export const c = () => sorgu([], 1);\n`);
      await until('uyarı', async () => { await ui.run(`__fnatlas.openTab('impact')`); return /Uyulmayan kurallar\s+1/.test(await text('#side')); });
      await ui.run(`(() => { const s = document.querySelector('#layers select'); s.value = 'rules'; s.dispatchEvent(new Event('change')); })()`);
      await until('katman', async () => /kurala uymayan \(1\)/.test(await text('#layers')));
    });
    await step('zaman çubuğu haritayı eski hâline götürür ve geri getirir', async () => {
      await ui.key('5', 53, 2);
      await until('çubuk', () => ui.run(`document.querySelector('.time input')?.max === '4'`));
      const git = (n) => ui.run(`(() => { const r = document.querySelector('.time input'); r.value = '${n}'; r.dispatchEvent(new Event('input')); })()`);
      await git(2);
      assert.match(await text('#side'), /adım 2[^]*3\. commit \/ 4[^]*Önceki noktadan beri eklenen\s+1\s+eski\.js/);
      assert.ok(await ui.run(`__fnatlas.map.layout.byId.has('src/eski.js') && __fnatlas.past.active()`));
      await git(4);
      assert.ok(await ui.run(`!__fnatlas.map.layout.byId.has('src/eski.js') && !__fnatlas.past.active()`));
      await until('çift', async () => /ekran\.js ↔ sorgu\.js|sorgu\.js ↔ ekran\.js/.test(await text('#side')));
      await git(1);
      await ui.run(`__fnatlas.goTo('src/db/sorgu.js#sorgu')`);
      assert.ok(await ui.run(`!__fnatlas.past.active()`));
    });
    await step('yeni commit yenileyince görünür', async () => {
      kaydet('son adım');
      await ui.key('5', 53, 2);
      await ui.run(`document.querySelector('.past .bar button').click()`);
      await until('yeni nokta', () => ui.run(`document.querySelector('.time input')?.max === '5'`));
      await ui.run(`__fnatlas.goTo('src/db/sorgu.js#sorgu')`);
    });
    await step('fonksiyonun geçmişi', async () => {
      await ui.run(`[...document.querySelectorAll('#panel .acts button')].find(x => x.innerText === 'Geçmişi').click()`);
      await until('liste', async () => /adım 3[^]*adım 1[^]*ilk sorgu/.test(await text('#evolution')));
      await ui.run(`document.querySelector('#evolution .row').click()`);
      assert.match(await text('#evolution .diff'), /\+ {2}let toplam = 3;/);
      assert.deepEqual(ui.errors, []);
    });
  }
  if (!only || only === '--coklu') {
    const kok = path.join(work, 'coklu'), yaz = (f, s) => (mkdirSync(path.dirname(path.join(kok, f)), { recursive: true }), writeFileSync(path.join(kok, f), s));
    yaz('ortak/package.json', '{"name":"@biz/ortak","main":"src/index.js"}');
    yaz('ortak/src/index.js', 'export function bicim(x) {\n  return String(x);\n}\n');
    yaz('sunucu/package.json', '{"name":"sunucu","type":"module","dependencies":{"express":"*","@biz/ortak":"*"}}');
    yaz('sunucu/app.js', "import express from 'express';\nimport { bicim } from '@biz/ortak';\nconst app = express();\nfunction listele(req, res) {\n  res.json(bicim(1));\n}\napp.get('/api/urunler', listele);\napp.listen(3000);\n");
    yaz('arayuz/src/urunler.js', "export async function yukle() {\n  return (await fetch('http://localhost:3000/api/urunler')).json();\n}\n");
    yaz('arayuz/src/sayfa.js', "import { yukle } from './urunler.js';\nexport async function ciz() {\n  document.body.textContent = await yukle();\n}\n");
    yaz('baska/x.js', 'export const x = 1;\n');
    for (const r of ['ortak', 'sunucu', 'arayuz']) for (const a of [['init', '-q'], ['add', '-A'], ['commit', '-qm', 'ilk']]) execFileSync('git', ['-C', path.join(kok, r), '-c', 'user.name=deneme', '-c', 'user.email=deneme@example.com', ...a], { stdio: 'pipe' });
    await ui?.close();
    process.env.FNATLAS_PICK = path.join(kok, 'ortak');
    ui = await launch({ args: [path.join(kok, 'arayuz'), path.join(kok, 'sunucu')] });
    const bagli = (x, y) => ui.run(`__fnatlas.graph().allEdges().some(e => e.from === ${JSON.stringify(x)} && e.to === ${JSON.stringify(y)})`);
    await step('iki repo tek haritada açılır, istek öbür repodaki koda bağlanır', async () => {
      await ui.ready();
      assert.ok(await bagli('arayuz/src/urunler.js#yukle', 'sunucu/app.js#listele'));
      assert.deepEqual(await ui.run(`[...new Set([...__fnatlas.graph().results.keys()].map(f => f.split('/')[0]))].sort()`), ['arayuz', 'sunucu']);
    });
    await step('haritaya repo eklenir, paket adıyla bağlanır, kayıtta etkisi üç repoda yanar', async () => {
      await ui.run(`document.querySelector('#repo').click()`);
      await until('menü', async () => (await ui.run(`document.body.innerText`)).includes('Bu haritaya repo ekle'));
      await ui.run(`[...document.querySelectorAll('.opt')].find(x => x.innerText.includes('Bu haritaya repo ekle')).click()`);
      await until('üçüncü repo', () => ui.run(`__fnatlas.graph().has('ortak/src/index.js#bicim')`));
      await ui.ready();
      assert.ok(await bagli('sunucu/app.js#listele', 'ortak/src/index.js#bicim'));
      await sleep(1500);
      yaz('ortak/src/index.js', 'export function bicim(x) {\n  return String(x) + "!";\n}\n');
      await until('etki', () => ui.run(`__fnatlas.map.items.some(i => i.id === 'arayuz/src/sayfa.js#ciz')`));
      await ui.run(`__fnatlas.map.fit(false)`);
      await sleep(500);
      if (process.env.FNATLAS_SHOT) await ui.shot(process.env.FNATLAS_SHOT + '/coklu.png');
    });
    await step('commit riski bütün repolara bakar, geçmiş tek repo ister', async () => {
      const r = await ui.run(`fnatlas.invoke('query', 'risk')`);
      assert.deepEqual(r.ok.files, [{ path: 'ortak/src/index.js', status: 'changed' }]);
      await ui.run(`__fnatlas.openTab('past')`);
      await until('açıklama', async () => (await text('#side')).includes('Geçmiş tek repo açıkken gösterilir'));
    });
    await step('repo çıkarılır, açık olan klasör ikinci kez eklenmez', async () => {
      const yol = JSON.stringify(path.join(kok, 'sunucu'));
      await ui.run(`fnatlas.invoke('dropRepo', ${yol})`);
      await until('iki repo', () => ui.run(`__fnatlas.graph().results.size > 0 && ![...__fnatlas.graph().results.keys()].some(f => f.startsWith('sunucu/'))`));
      await ui.ready();
      await ui.run(`fnatlas.invoke('dropRepo', ${JSON.stringify(path.join(kok, 'arayuz'))})`);
      await until('tek repo', () => ui.run(`__fnatlas.graph().results.has('src/index.js')`));
      await ui.ready();
      await ui.run(`fnatlas.invoke('addRepo')`);
      await until('uyarı', async () => (await ui.run(`document.body.innerText`)).includes('Bu klasör eklenemedi'));
    });
    await step('arayüzde hata yok', async () => assert.deepEqual(ui.errors, []));
  }
  if (!only || only === '--harita') {
    const kod = path.join(work, 'harita'), g = (...a) => execFileSync('git', ['-C', kod, '-c', 'user.name=deneme', '-c', 'user.email=deneme@example.com', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', stdio: 'pipe' });
    const yaz = (f, s) => (mkdirSync(path.dirname(path.join(kod, f)), { recursive: true }), writeFileSync(path.join(kod, f), s));
    const a = (imza, govde, eski = true) => `export function topla(${imza}) {\n  return ${govde};\n}\n${eski ? 'export function eski() {\n  return yardim();\n}\nfunction yardim() {\n  return 1;\n}\n' : ''}`;
    const kaydet = (ad) => (g('add', '-A'), g('commit', '-qm', ad));
    mkdirSync(kod);
    g('init', '-q', '-b', 'ana');
    yaz('src/hesap/a.ts', a('x: number', 'x'));
    yaz('src/ekran/b.ts', `import { eski, topla } from '../hesap/a';\nexport function b() {\n  return topla(1) + eski();\n}\n`);
    yaz('src/ekran/d.ts', 'export const d = 1;\n');
    yaz('lib/e.ts', 'export const e = 1;\n');
    kaydet('ilk');
    g('checkout', '-qb', 'imza');
    yaz('src/hesap/a.ts', a('x: number, y: number', 'x + y', false));
    yaz('src/ekran/b.ts', `import { topla } from '../hesap/a';\nexport function b() {\n  return topla(1, 2);\n}\n`);
    kaydet('imza');
    g('checkout', '-q', 'ana');
    yaz('src/ekran/c.ts', `import { eski, topla } from '../hesap/a';\nexport function c() {\n  return topla(5) + eski();\n}\n`);
    kaydet('yeni ekran');
    await ui?.close();
    const kayit = (process.env.FNATLAS_SAVE = path.join(work, 'kayit'));
    mkdirSync(kayit);
    ui = await launch({ args: [kod] });
    await ui.ready();
    const bas = (sel, ad) => ui.run(`(() => { const x = [...document.querySelectorAll(${JSON.stringify(sel)})].find(x => (x.innerText || x.title).includes(${JSON.stringify(ad)})); if (!x) throw new Error('düğme yok'); x.click(); })()`);
    await step('"Silsem ne olur?" bozulacak yerleri gösterir, dosyaya dokunmaz', async () => {
      await ui.run(`__fnatlas.goTo('src/hesap/a.ts#eski')`);
      await bas('#panel .btn', 'Silsem ne olur?');
      const side = await text('#side');
      for (const x of [/eski silinseydi/, /Bozulacak yerler\s+2/, /b\.ts:3/, /c\.ts:3/, /Başka kullananı kalmayacak\s+1/, /yardim/]) assert.match(side, x);
      assert.equal(g('status', '--porcelain'), '');
    });
    await step('iki branch: birleşince kırılacak yerler bulunur, açık branch değişmez', async () => {
      await ui.run(`__fnatlas.openTab('risk')`);
      await until('düğme', () => ui.run(`document.querySelectorAll('#side .run .btn').length > 0`));
      await bas('#side .run .btn', "İki branch'i karşılaştır");
      await until('liste', () => ui.run(`document.querySelectorAll('.pair select').length === 2`));
      assert.deepEqual(await ui.run(`[...document.querySelectorAll('.pair select')].map(x => x.value)`), ['ana', 'imza']);
      await bas('.pair .btn', 'Karşılaştır');
      await until('sonuç', async () => /2 yerde sorun/.test(await text('#side')), 60000);
      const side = await text('#side');
      for (const x of [/Silinen yeri kullananlar\s+1/, /Uymayan çağrılar\s+1/, /ana topla için 1 değer veriyor, imza içinde 2 gerekiyor/]) assert.match(side, x);
      assert.equal(g('branch', '--show-current').trim(), 'ana');
      if (process.env.FNATLAS_SHOT) await ui.shot(process.env.FNATLAS_SHOT + '/branch.png');
      await ui.key('Escape', 27);
      await until('kapandı', () => ui.run(`!document.querySelector('.pair')`));
    });
    const kutu = (id) => ui.run(`(() => { const b = __fnatlas.map.layout.byId.get(${JSON.stringify(id)}); return { x: b.x, y: b.y, w: b.w, h: b.h }; })()`);
    /** Haritadaki noktanın penceredeki yeri; bütün harita ekrandayken. */
    const ekranda = (x, y) => ui.run(`(() => { const m = __fnatlas.map, c = m.camera, r = document.querySelector('#over').getBoundingClientRect(); return [r.x + r.width / 2 + (${x} - c.x) * c.z, r.y + r.height / 2 + (${y} - c.y) * c.z]; })()`);
    const fare = (type, [x, y], buttons = 1) => ui.cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: 1 });
    const ortusen = () => ui.run(`(() => { let n = 0; for (const p of __fnatlas.map.layout.boxes) for (const a of p.children) { if (a.x < p.x || a.y < p.y || a.x + a.w > p.x + p.w + 0.01 || a.y + a.h > p.y + p.h + 0.01) n++; for (const b of p.children) if (a !== b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) n++; } return n; })()`);
    let yeni;
    await step('kutu elle sürüklenir, kutular üst üste binmez, geri alınır', async () => {
      await ui.run(`__fnatlas.select(null); document.querySelector('#tools button').click(); __fnatlas.map.fit(false)`);
      await sleep(200);
      const once = await kutu('lib/'), tut = await ekranda(once.x + once.w / 2, once.y + 12), birak = await ekranda(once.x + once.w / 2 + 60, once.y + 212);
      await fare('mouseMoved', tut, 0);
      await fare('mousePressed', tut);
      for (const k of [0.3, 0.7, 1]) await fare('mouseMoved', [tut[0] + (birak[0] - tut[0]) * k, tut[1] + (birak[1] - tut[1]) * k]);
      await fare('mouseReleased', birak, 0);
      await until('taşındı', async () => (await kutu('lib/')).y > once.y + 150);
      yeni = await kutu('lib/');
      assert.ok(Math.abs(yeni.x - once.x - 60) < 4 && Math.abs(yeni.y - once.y - 200) < 4, JSON.stringify([once, yeni]));
      assert.equal(await ortusen(), 0);
      // Başka bir kutunun üstüne bırakınca öbürü aşağı kayar.
      await ui.run(`(() => { const m = __fnatlas.map, b = m.layout.byId.get('src/ekran/d.ts'); m.onMove(b, [0, 0]); })()`);
      assert.equal(await ortusen(), 0);
      await ui.run(`document.querySelector('#over').focus()`);
      await ui.key('z', 90, 2);
      assert.deepEqual(await ui.run(`Object.keys(__fnatlas.map.moves)`), ['lib/']);
      if (process.env.FNATLAS_SHOT) await ui.shot(process.env.FNATLAS_SHOT + '/yerlesim.png');
      await ui.key('Escape', 27);
      assert.equal(await ui.run(`document.querySelector('#arrange').hidden`), true);
    });
    await step('not ve etiket yazılır, kayıt sırasında imleç kaybolmaz', async () => {
      await ui.run(`__fnatlas.goTo('src/hesap/a.ts#topla')`);
      await bas('#panel .btn', 'Not');
      await ui.type('Toplamayı burada yap');
      yaz('src/ekran/d.ts', 'export const d = 2;\n');
      await until('kayıt', () => ui.run(`__fnatlas.shown()?.impact?.files?.includes('src/ekran/d.ts')`));
      await ui.type(', başka yerde değil');
      await ui.run(`(() => { const i = document.querySelector('.notebox input'); i.value = 'önemli, para'; i.dispatchEvent(new Event('change')); })()`);
      assert.deepEqual(await ui.run(`__fnatlas.notes.notes()`), { 'src/hesap/a.ts#topla': { text: 'Toplamayı burada yap, başka yerde değil', tags: ['önemli', 'para'] } });
    });
    await step('rehberli tur hazırlanır ve oynatılır', async () => {
      await ui.key('6', 54, 2);
      await bas('#side .btn', 'Yeni tur hazırla');
      await bas('#side .btn', 'Seçili yeri durak yap');
      await ui.run(`__fnatlas.select('src/ekran/b.ts')`);
      await bas('#side .btn', 'Seçili yeri durak yap');
      await ui.run(`document.querySelectorAll('.stop textarea')[1].focus()`);
      await ui.type('Ekran buradan başlar');
      await bas('#side .btn', 'Oynat');
      assert.match(await text('#tour'), /1 \/ 2[\s\S]*topla[\s\S]*Toplamayı burada yap/); // durak metni boşsa yerin notu okunur
      await ui.key('PageDown', 34);
      await until('ikinci durak', async () => /2 \/ 2[\s\S]*b\.ts[\s\S]*Ekran buradan başlar/.test(await text('#tour')));
      assert.equal(await ui.run(`__fnatlas.selected()`), 'src/ekran/b.ts');
      await sleep(700);
      if (process.env.FNATLAS_SHOT) await ui.shot(process.env.FNATLAS_SHOT + '/tur.png');
      await ui.key('Escape', 27);
      assert.equal(await ui.run(`document.querySelector('#tour').hidden`), true);
    });
    await step('notlar dosyaya aktarılır, bozuk dosya reddedilir', async () => {
      const dosya = await ui.run(`__fnatlas.notes.text()`);
      assert.deepEqual(Object.keys(JSON.parse(dosya)), ['fnatlas', 'notes', 'tours', 'moves']);
      for (const x of ['{', '[]', '{"notes":{}}', 'null']) assert.equal(await ui.run(`__fnatlas.notes.merge(${JSON.stringify(x)})`), false);
      const ek = JSON.stringify({ fnatlas: 1, notes: { 'yok.ts#x': { text: 'eski', tags: [1, 'a'] }, 'b': 5 }, moves: { 'lib/': [-5, 'x'] }, tours: [null, { name: 'Boş' }] });
      assert.equal(await ui.run(`__fnatlas.notes.merge(${JSON.stringify(ek)})`), true);
      assert.deepEqual(await ui.run(`Object.keys(__fnatlas.notes.notes())`), ['src/hesap/a.ts#topla', 'yok.ts#x']);
      await ui.run(`__fnatlas.openTab('notes')`);
      if (await ui.run(`!!document.querySelector('.stop')`)) await bas('#side .btn', 'Bitti');
      assert.match(await text('#side'), /artık yok/);
    });
    await step('notlar, tur ve yerleşim yeniden açılınca durur, repoya yazılmaz', async () => {
      await sleep(1800);
      const data = ui.data, hata = ui.errors;
      await ui.close(true);
      assert.deepEqual(hata, []);
      assert.equal(g('status', '--porcelain').trim(), 'M src/ekran/d.ts');
      ui = await launch({ args: [kod], data });
      await ui.ready();
      const simdi = await kutu('lib/');
      assert.ok(Math.abs(simdi.x - yeni.x) < 1 && Math.abs(simdi.y - yeni.y) < 1);
      assert.equal(await ui.run(`__fnatlas.notes.notes()['src/hesap/a.ts#topla'].tags.length`), 2);
      assert.deepEqual(await ui.run(`__fnatlas.notes.tours().map(x => x.stops.length)`), [2, 0]);
    });
    await step('paylaşma: HTML, görsel ve şema kaydedilir; kod ve notlar sorulmadan girmez', async () => {
      const ac = () => bas('#top .flat[aria-label="Paylaş"]', '');
      const bekle = (ad) => until(ad, async () => (await text('#share .state')).includes('Kaydedildi'));
      await ac();
      assert.match(await ui.run(`document.querySelector('#share img').src`), /^data:image\/svg/);
      await until('şema çizildi', () => ui.run(`document.querySelector('#share img').naturalWidth > 0`));
      if (process.env.FNATLAS_SHOT) await ui.shot(process.env.FNATLAS_SHOT + '/paylas.png');
      await bas('#share .btn', 'HTML olarak kaydet');
      await bekle('html');
      const sade = readFileSync(path.join(kayit, 'harita-harita.html'), 'utf8');
      for (const x of ['return', 'Toplamayı burada yap', 'Ekran buradan başlar', kod, kod.replaceAll('\\', '\\\\')]) assert.ok(!sade.slice(sade.indexOf('id="data"'), sade.indexOf('</script>', sade.indexOf('id="data"'))).includes(x), x);
      await ui.run(`document.querySelector('#share input[value="yes"]').click(); document.querySelector('#share .check input').click()`);
      assert.match(await text('#share'), /anahtar ya da şifre/);
      await bas('#share .btn', 'HTML olarak kaydet');
      await until('kodlu html', async () => readFileSync(path.join(kayit, 'harita-harita.html'), 'utf8').includes('Toplamayı burada yap'));
      await until('yazıldı', async () => (await text('#share .state')).includes('Kaydedildi'));
      await bas('#share .btn', 'Bütün haritayı kaydet');
      await until('png', () => existsSync(path.join(kayit, 'harita-harita.png')));
      await bekle('png');
      assert.equal(readFileSync(path.join(kayit, 'harita-harita.png')).readUInt32BE(16), 4000);
      await bas('#share .btn', 'SVG olarak kaydet');
      await until('svg', () => existsSync(path.join(kayit, 'harita-sema.svg')));
      await bekle('svg');
      await ui.key('Escape', 27);
      await until('pencere kapandı', () => ui.run(`!document.querySelector('#share')`));
    });
    await step('paylaşılan HTML tarayıcıda tek başına çalışır', async () => {
      const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
      if (!edge) return console.log('  Edge bulunamadı, atlandı');
      const s = await browse(edge, pathToFileURL(path.join(kayit, 'harita-harita.html')).href);
      try {
        await until('sayfa', () => s.run(`!!document.querySelector('#status span')`));
        assert.match(await s.run(`document.querySelector('#status').innerText`), /5 dosya/);
        await s.run(`(() => { const i = document.querySelector('#top input'); i.focus(); i.value = 'topla'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); })()`);
        assert.match(await s.run(`document.querySelector('#panel').innerText`), /Toplamayı burada yap[\s\S]*Kullananlar[\s\S]*Kod[\s\S]*return/);
        await s.run(`document.querySelector('#top .right button').click()`);
        assert.match(await s.run(`document.querySelector('#tour').innerText`), /1 \/ 2/);
        await sleep(900);
        if (process.env.FNATLAS_SHOT) await s.shot(process.env.FNATLAS_SHOT + '/sayfa.png');
        assert.deepEqual(s.errors, []);
      } finally {
        await s.close();
      }
    });
    await step('çalışma kaydı: yalnızca düğmeyle başlar, gerçek çağrılar haritada oynar', async () => {
      yaz('package.json', JSON.stringify({ name: 'harita', type: 'module', scripts: { start: 'node calis/ana.js' } }));
      yaz('calis/islem.js', `export const topla = (a, b) => a + b;\nexport const carp = (a, b) => {\n  let t = 0;\n  for (let i = 0; i < 3e5; i++) t += a * b;\n  return t;\n};\n`);
      yaz('calis/ana.js', `import { carp, topla } from './islem.js';\nimport * as hepsi from './islem.js';\nimport { writeFileSync } from 'node:fs';\nconst islem = { carp, topla };\nwriteFileSync('calisti.txt', 'x');\nfunction yap(ad, a, b) {\n  return islem[ad](a, b);\n}\nfunction dolayli(ad) {\n  return hepsi[ad](1, 2);\n}\nlet n = 0;\nconst t = setInterval(() => {\n  yap(n % 2 ? 'topla' : 'carp', 'cok-gizli', 2);\n  dolayli('carp');\n  if (++n === 12) { clearInterval(t); console.log('program bitti'); }\n}, 70);\n`);
      await until('dosyalar haritada', () => ui.run(`__fnatlas.graph().has('calis/ana.js#yap')`));
      await ui.run(`__fnatlas.select(null)`);
      await ui.key('7', 55, 2);
      await until('betik listesi', async () => (await text('#side')).includes('node calis/ana.js'));
      await sleep(300);
      assert.ok(!existsSync(path.join(kod, 'calisti.txt')));
      await bas('#side .btn', 'Kaydı başlat');
      await until('canlı yanma', () => ui.run(`__fnatlas.runs.busy() && __fnatlas.map.items.length > 0`), 30000);
      await until('kayıt bitti', () => ui.run(`!__fnatlas.runs.busy() && !!__fnatlas.runs.last()`), 30000);
      assert.ok(existsSync(path.join(kod, 'calisti.txt')));
      const k = await ui.run(`__fnatlas.runs.last()`);
      assert.deepEqual([k.places['calis/ana.js#yap'].n, k.places['calis/islem.js#topla'].n, k.places['calis/islem.js#carp'].n], [12, 6, 18]);
      assert.ok(!JSON.stringify(k).includes('gizli'));
      const yan = await text('#side');
      assert.match(yan, /npm run start[\s\S]*program bitti|program bitti[\s\S]*npm run start/);
      assert.match(yan, /12 kez/);
      assert.match(yan, /Çalıştığı görülen olası bağlantılar[\s\S]*yap → carp/);
      assert.match(yan, /Haritada olmayan çağrılar[\s\S]*dolayli → carp/);
      await ui.run(`__fnatlas.runs.move(3)`);
      assert.match(await text('#side'), /Adım 4 \//);
      await ui.run(`__fnatlas.map.fit(false)`);
      await sleep(400);
      if (process.env.FNATLAS_SHOT) await ui.shot(process.env.FNATLAS_SHOT + '/kayit.png');
    });
    await step('kayıt durdurulur, uzak adres reddedilir', async () => {
      yaz('package.json', JSON.stringify({ name: 'harita', type: 'module', scripts: { start: 'node calis/sonsuz.js' } }));
      yaz('calis/sonsuz.js', `import { topla } from './islem.js';\nsetInterval(() => topla(1, 2), 50);\n`);
      await until('dosya', () => ui.run(`__fnatlas.graph().has('calis/sonsuz.js')`));
      await bas('#side .btn', 'Kaydı başlat');
      await until('çalışıyor', () => ui.run(`__fnatlas.runs.busy() && __fnatlas.map.items.length > 0`), 30000);
      await bas('#side .btn', 'Kaydı durdur');
      await until('durdu', () => ui.run(`!__fnatlas.runs.busy()`), 10000);
      await ui.run(`[...document.querySelectorAll('.kinds input')].find(x => x.value === 'page').click()`);
      await ui.run(`(() => { const i = document.querySelector('.recording input[type=text]'); i.value = 'https://example.com'; i.dispatchEvent(new Event('input')); })()`);
      await bas('#side .btn', 'Kaydı başlat');
      await until('uyarı', async () => (await text('#side')).includes('Yalnızca bu bilgisayardaki adresler açılır'));
    });
    await step('arayüzde hata yok', async () => assert.deepEqual(ui.errors, []));
  }
  if (!only || only === '--diller') for (const [dil, dosya, ad, kullanan, eski, yeni] of [
    ['python', 'app/servis/depo.py', 'Depo', 'test_depo.py', 'SINIR = 50', 'SINIR = 60'],
    ['go', 'internal/depo/depo.go', 'Depo', 'main.go', /$/, '\nfunc Ek() int { return 1 }\n'],
    ['csharp', 'Ui/Yardim.cs', 'Yardim.Yazdir', 'Pencere.cs', 'Console.WriteLine(s)', 'Console.WriteLine(s + "!")'],
    ['vue', null],
    ['svelte', null],
  ])
    await step(`${dil}: harita, bağlantı ve kaydetme`, async () => {
      await ui?.close();
      const web = path.join(work, dil);
      cpSync(path.resolve(import.meta.dirname, '../../../fixtures', dil), web, { recursive: true });
      ui = await launch({ args: [web] });
      await ui.ready();
      assert.ok((await ui.run('__fnatlas.graph().symbols.size')) > 5);
      if (!dosya) return;
      await ui.run(`__fnatlas.goTo(${JSON.stringify(`${dosya}#${ad}`)})`);
      await until('kullananlar', async () => (await text('#panel')).includes(kullanan));
      const kod = path.join(web, dosya), once = readFileSync(kod, 'utf8');
      assert.notEqual(once.replace(eski, yeni), once);
      writeFileSync(kod, once.replace(eski, yeni));
      await until('etki', async () => { await ui.run(`__fnatlas.openTab('impact')`); return (await text('#side')).includes(path.basename(dosya)); });
      assert.deepEqual(ui.errors, []);
    });
  await step('arayüzde hata yok', () => assert.deepEqual(ui.errors, []));
} finally {
  if (ui && failedCount) console.log(ui.log().slice(-3000));
  await ui?.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(failedCount ? 1 : 0);
