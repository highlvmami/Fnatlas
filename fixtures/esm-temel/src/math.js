export function add(a, b) {
  return a + b;
}
export const mul = (a, b) => a * b;
export function sumAll(list) {
  return list.reduce((acc, n) => add(acc, n), 0);
}
export default function square(n) {
  return mul(n, n);
}
