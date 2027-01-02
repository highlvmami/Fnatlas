import { mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';

// Her test dosyası kendi geçici klasöründe çalışır; biri öbürünün geçici dosyalarını görmez.
const own = path.join(os.tmpdir(), `fnatlas-sinama-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
mkdirSync(own);
process.env.TEMP = process.env.TMP = process.env.TMPDIR = own;
afterAll(() => {
  try {
    rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    /* süren bir süreç klasörü tutuyor olabilir */
  }
});
