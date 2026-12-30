export const INITIAL = { count: 0 };
const types = { inc, dec: (s) => ({ count: s.count - 1 }) };
function inc(s) {
  return { count: s.count + 1 };
}
export function reducer(state = INITIAL, action) {
  const step = types[action.type];
  return step ? step(state) : state;
}
