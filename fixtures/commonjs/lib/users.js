const db = require('./db');
const { hash, check } = require('./crypto');

exports.create = function (name, password) {
  db.put(name, { name, password: hash(password) });
  return exports.find(name);
};
exports.find = (name) => db.get(name);
exports.login = (name, password) => {
  const user = exports.find(name);
  return user && check(password, user.password);
};
