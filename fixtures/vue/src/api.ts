export async function getir(id: number) {
  return istek(`/api/not/${id}`);
}
export async function sil(id: number) {
  return istek(`/api/not/${id}`);
}
function istek(yol: string) {
  return fetch(yol);
}
