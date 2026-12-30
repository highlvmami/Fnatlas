import { sumAll as total } from './math.js';
import * as math from './math.js';

export const CURRENCY = 'TL';
export function money(n) {
  return `${n.toFixed(2)} ${CURRENCY}`;
}
export function invoice(items) {
  // add(1, 2) burada yalnızca yorum: bağlantı sayılmaz
  const net = total(items.map((i) => i.price));
  return money(math.add(net, tax(net)));
}
function tax(net) {
  return math.mul(net, 0.2);
}
