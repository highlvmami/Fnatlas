export function parse(s) {
  return clean(s).length;
}
const clean = (s) => s.replace('b', '');
