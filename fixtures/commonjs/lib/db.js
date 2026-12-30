const store = new Map();
function get(key) {
  return store.get(key);
}
function put(key, value) {
  audit('put', key);
  store.set(key, value);
}
function audit(action, key) {
  console.log(action, key);
}
module.exports = { get, put };
