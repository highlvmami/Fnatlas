import { run, direct } from './run.js';

export class Loader {
  load(plugin) {
    plugin.activateFnatlas(this);
  }
}
export const plugin = {
  activateFnatlas(loader) {
    return run('start') && direct();
  },
};
new Loader().load(plugin);
