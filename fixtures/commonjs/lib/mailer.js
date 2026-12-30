class Mailer {
  send(to, text) {
    return this.log(`${to}: ${text}`);
  }
  log(line) {
    console.log(line);
  }
}
module.exports = Mailer;
