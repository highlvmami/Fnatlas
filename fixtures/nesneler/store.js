export function createStore(reducer) {
  let state = reducer(undefined, {});
  const listeners = [];
  function dispatch(action) {
    state = reducer(state, action);
    listeners.forEach((l) => l(state));
  }
  return {
    dispatch,
    getState: () => state,
    subscribe(fn) {
      listeners.push(fn);
      return () => drop(listeners, fn);
    },
  };
}
function drop(list, item) {
  list.splice(list.indexOf(item), 1);
}
