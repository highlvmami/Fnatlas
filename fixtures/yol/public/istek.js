const KOK = '/api';
export async function istek(yol, { method = 'GET', body } = {}) {
  const res = await fetch(`${KOK}${yol}`, { method, body: JSON.stringify(body) });
  return res.json();
}
export const http = {
  sil: (yol) => istek(yol, { method: 'DELETE' }),
  yaz: (yol, body) => istek(yol, { method: 'PATCH', body }),
};
