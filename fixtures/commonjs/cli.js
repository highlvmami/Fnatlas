const { register, signIn } = require('.');
const [, , cmd, name, pass] = process.argv;
if (cmd === 'register') register(name, pass);
else signIn(name, pass);
