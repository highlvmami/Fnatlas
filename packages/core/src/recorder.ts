// Kullanıcı kaydı başlatınca, çalıştırdığı Node programına --import ile eklenir. Kaynağa dokunmaz,
// yalnızca çalışan fonksiyonların yerini ve sayısını Fnatlas'a yazar. Bağlantı koparsa kendini kapatır.
import { openSync, readFileSync, writeSync } from 'node:fs';
import { Session } from 'node:inspector';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Tap } from './tap.ts';

const to = process.env.FNATLAS_RECORD, root = process.env.FNATLAS_RECORD_ROOT;
if (to && root)
  try {
    begin(to, root);
  } catch {
    /* kayıt kurulamadıysa program normal çalışır */
  }

function begin(pipe: string, base: string): void {
  const inside = (url: string): string | null => {
    try {
      const file = url.startsWith('file:') ? fileURLToPath(url) : path.isAbsolute(url) ? url : null, rel = file && path.relative(base, file).replace(/\\/g, '/');
      return rel && !rel.startsWith('..') && !path.isAbsolute(rel) && !/(?:^|\/)(?:node_modules|\.git)\//.test(rel) ? rel : null;
    } catch {
      return null;
    }
  };
  const session = new Session();
  session.connect();
  let fd = 0, timer: NodeJS.Timeout | undefined, turn = 0;
  const stop = (): void => (clearInterval(timer), session.disconnect());
  const tap = new Tap({
    post: (method, params, done) => session.post(method, params, (e: Error | null, r?: object) => done(e ? null : r)),
    wanted: (url) => !!inside(url),
    locate: inside,
    read: (url, done) => {
      let text: string | null = null;
      try {
        if (inside(url)) text = readFileSync(fileURLToPath(url), 'utf8');
      } catch {
        /* haritası yok */
      }
      done(text);
    },
    emit: (b) => {
      try {
        fd ||= openSync(pipe, 'w');
        const line = Buffer.from(JSON.stringify(b) + '\n');
        for (let at = 0; at < line.length; ) at += writeSync(fd, line, at);
      } catch {
        stop();
      }
    },
  });
  session.on('Debugger.scriptParsed', (m: { params: object }) => tap.parsed(m.params as Parameters<Tap['parsed']>[0]));
  tap.start();
  timer = setInterval(() => tap.tick(++turn % 16 === 0), 60);
  timer.unref();
  process.on('exit', () => (tap.tick(true), stop()));
}
