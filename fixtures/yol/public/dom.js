export function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
  e.append(...kids);
  return e;
}
export const dugme = (yazi, onclick) => el('button', { onclick }, yazi);
export function formBagla(form, gonder) {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    gonder(Object.fromEntries(new FormData(form)));
  });
}
export function menu(items) {
  return el('div', {}, ...items.map((i) => dugme(i.label, i.onClick)));
}
