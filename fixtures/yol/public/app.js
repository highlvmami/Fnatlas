import { http, istek } from './istek.js';
import { el, dugme, formBagla, menu } from './dom.js';

const yenile = document.getElementById('yenile');
yenile.addEventListener('click', yukle);
formBagla(document.getElementById('yeni'), async (data) => {
  await istek('/posts', { method: 'POST', body: data });
  yukle();
});

async function yukle(once) {
  const list = await istek(`/posts${once ? `?once=${once}` : ''}`);
  document.getElementById('liste').replaceChildren(...list.map(satir));
}
function satir(post) {
  const pinle = async () => {
    await istek(`/posts/${post.id}/pin`, { method: post.pinned ? 'DELETE' : 'POST' });
  };
  return el('li', {}, post.text,
    el('button', { onclick: () => http.sil(`/posts/${post.id}`) }, 'Sil'),
    el('button', { onclick: pinle }, 'Sabitle'),
    dugme('Yönetici yap', () => http.yaz(`/admin/users/${post.userId}/role`, { role: 'admin' })),
    menu([{ label: 'Bildir', onClick: () => istek(`/reports/${post.id}`, { method: 'POST' }) }]),
    hizliMenu(post, () => yenile));
}
function hizliMenu(post, eleman) {
  return menu([post.id && { label: 'Hızlı sabitle', onClick: async () => {
    await istek(`/posts/${post.id}/pin`, { method: 'POST' });
    eleman().remove();
  } }]);
}
istek('/tags');
fetch('https://example.com/sayac');
