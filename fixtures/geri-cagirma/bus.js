const handlers = {};
export function on(name, fn) {
  (handlers[name] ??= []).push(fn);
}
export function emit(name, data) {
  for (const fn of handlers[name] ?? []) fn(data);
}
