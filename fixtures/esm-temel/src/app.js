import { makeInvoice, add, square, money } from './index.js';
import './setup.js';

const START = add(1, 2);

export function run() {
  const text = 'square(3) metin içinde: bağlantı değil';
  return makeInvoice([{ price: square(START) }]) + text;
}
export function show() {
  return [1, 2].map(money);
}
run();
