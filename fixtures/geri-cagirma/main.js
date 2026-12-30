import { on, emit } from './bus.js';
import { debounce, pipe, retry } from './util.js';
import { trim, lower, slug } from './steps.js';

export const toSlug = pipe(trim, lower, slug);

function save(title) {
  return retry(() => write(toSlug(title)));
}
function write(name) {
  emit('saved', name);
}
const saveLater = debounce(save, 100);

function onSaved(name) {
  console.log(name);
}
on('saved', onSaved);
on('typed', (t) => saveLater(t));

export function type(text) {
  emit('typed', text);
  setTimeout(flush, 10);
  function flush() {
    [text].forEach(save);
  }
}
