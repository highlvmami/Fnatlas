import { commands } from './commands.js';

export function run(name) {
  return commands[name]();
}
export function direct() {
  return commands['stop']() + commands.start();
}
export async function lazy() {
  const page = await import('./pages/home.js');
  return page.render();
}
export async function anyPage(name) {
  const page = await import(`./pages/${name}.js`);
  return page.render();
}
export function viaEval() {
  return eval('direct()');
}
