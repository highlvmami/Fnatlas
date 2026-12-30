import { spawn } from 'node:child_process';
import { writeSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import { run } from '@fnatlas/cli';
import { compilerPath, readJson, repoDb } from './places.ts';

/** Çıktı yarım kalmasın diye doğrudan ve sırayla yazılır. */
const write = (fd: number, s: string): void => {
  const b = Buffer.from(s + '\n');
  for (let i = 0; i < b.length; )
    try {
      i += writeSync(fd, b, i);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EAGAIN') continue;
      return; // karşı taraf kapandı (ör. | head)
    }
};
app.disableHardwareAcceleration();
app.setPath('sessionData', path.join(os.tmpdir(), 'fnatlas-cli')); // açık pencerenin tarayıcı önbelleğine dokunulmaz
const settings = readJson<{ language?: string; exclude?: unknown }>('settings.json', {});
const locale = Intl.DateTimeFormat().resolvedOptions().locale;
const code = await run(process.argv.slice(process.argv.indexOf('--cli') + 1), {
  version: app.getVersion(),
  cwd: process.cwd(),
  lang: settings.language === 'en' || settings.language === 'tr' ? settings.language : locale.startsWith('tr') ? 'tr' : 'en',
  color: !!process.stdout.isTTY && !process.env.NO_COLOR,
  out: (s) => write(1, s),
  err: (s) => write(2, s),
  compiler: compilerPath(),
  exclude: Array.isArray(settings.exclude) ? settings.exclude.filter((x): x is string => typeof x === 'string') : [],
  db: repoDb,
  open: (dir) => spawn(process.execPath, [...(app.isPackaged ? [] : [app.getAppPath()]), dir], { detached: true, stdio: 'ignore' }).unref(),
});
app.exit(code);
