export const commands = {
  start() {
    return boot();
  },
  stop: () => halt('komut'),
  version: '1.0',
};
function boot() {
  return 'açık';
}
export function halt(why) {
  return why;
}
