async function request(method, path, body) {
  const res = await fetch(`/api${path}`, { method, body: JSON.stringify(body) });
  return res.json();
}
export const api = {
  get: (p) => request('GET', p),
  post: (p, b) => request('POST', p, b),
  del(p) {
    return request('DELETE', p);
  },
};
