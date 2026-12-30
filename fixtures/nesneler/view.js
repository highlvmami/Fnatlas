import { createStore } from './store.js';
import { reducer } from './reducer.js';

export const store = createStore(reducer);
const { dispatch, getState } = store;

export const actions = {
  up: () => dispatch({ type: 'inc' }),
  nested: {
    down() {
      dispatch({ type: 'dec' });
    },
  },
};
export function render() {
  return `Sayı: ${getState().count}`;
}
store.subscribe(render);
actions.up();
actions.nested.down();
