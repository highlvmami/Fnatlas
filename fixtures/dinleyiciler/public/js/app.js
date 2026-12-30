import { $, h } from './dom.js';
import { api } from '/js/api.js';

const list = $('#list');

async function save() {
  const item = await api.post('/items', { at: Date.now() });
  addRow(item);
}
function addRow(item) {
  list.append(h('li', { onclick: () => remove(item) }, item.name));
}
async function remove(item) {
  await api.del(`/items/${item.id}`);
  refresh();
}
async function refresh() {
  list.replaceChildren();
  (await api.get('/items')).forEach(addRow);
}
$('#save').addEventListener('click', save);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
