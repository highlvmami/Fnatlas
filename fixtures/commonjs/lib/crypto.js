const SALT = 'x1';
exports.hash = (s) => s + SALT;
exports.check = (s, h) => exports.hash(s) === h;
