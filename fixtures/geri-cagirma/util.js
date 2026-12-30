export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
export const pipe = (...fns) => (x) => fns.reduce((v, f) => f(v), x);
export function retry(fn, n = 3) {
  try {
    return fn();
  } catch (e) {
    if (n > 0) return retry(fn, n - 1);
    throw e;
  }
}
