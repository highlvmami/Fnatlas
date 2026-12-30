// Gerçek uygulamayı görünmeden açar ve ana özellikleri dener. Kullanım: npm run test:e2e
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, sleep, until } from './drive.mjs';

const work = mkdtempSync(path.join(os.tmpdir(), 'fnatlas-repo-')), repo = path.join(work, 'deneme');
cpSync(path.resolve(import.meta.dirname, '../../../fixtures/express'), repo, { recursive: true });
writeFileSync(path.join(repo, '.env'), 'GIZLI_ANAHTAR=cok-gizli');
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
try {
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
  await step('tema ayarı uygulanır ve saklanır', async () => {
    await ui.run(`document.querySelector('[aria-label="Ayarlar"]').click()`);
    for (const theme of ['light', 'dark']) {
      await ui.run(`(() => { const s = document.querySelector('#settings select'); s.value = '${theme}'; s.dispatchEvent(new Event('change')); })()`);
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
  const data = ui.data;
  await ui.close(true);
  await step('yeniden açılışta geçmiş ve son repolar durur', async () => {
    ui = await launch({ data });
    await until('son açılan', async () => (await text('.welcome')).includes('deneme'));
    await ui.run(`document.querySelector('.recent button').click()`);
    await ui.ready();
    assert.match(await text('#impact .hist'), /session\.js/);
  });
  await step('arayüzde hata yok', () => assert.deepEqual(ui.errors, []));
} finally {
  if (ui && failedCount) console.log(ui.log().slice(-3000));
  await ui?.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(failedCount ? 1 : 0);
