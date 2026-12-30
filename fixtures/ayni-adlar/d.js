import { first, second } from './c.js';

class Reader {
  first() {
    return second('d');
  }
  second() {
    return this.first();
  }
}
class Writer {
  first() {
    return first('w');
  }
}
export function go() {
  const r = new Reader();
  const w = new Writer();
  return r.second() + w.first();
}
