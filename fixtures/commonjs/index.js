const users = require('./lib/users');
const Mailer = require('./lib/mailer');

const mailer = new Mailer();

function register(name, password) {
  const user = users.create(name, password);
  mailer.send(name, 'hoş geldin');
  return user;
}
function signIn(name, password) {
  if (!users.login(name, password)) mailer.send(name, 'hatalı giriş');
}
module.exports.register = register;
module.exports.signIn = signIn;
