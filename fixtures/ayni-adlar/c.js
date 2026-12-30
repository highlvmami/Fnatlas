import { parse } from './a.js';
import { parse as parseB } from './b.js';

export function first(s) {
  return parse(s);
}
export function second(s) {
  return parseB(s);
}
export function shadow(s) {
  const parse = (x) => x + 1;
  return parse(s);
}
export function param(parse) {
  return parse('x');
}
export function json(s) {
  return JSON.parse(s);
}
export function own(s) {
  function clean(v) {
    return v;
  }
  return clean(first(s));
}
