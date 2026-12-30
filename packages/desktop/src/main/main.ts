import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';

// Aynı program iki işe yarar: harita penceresi ve "fnatlas" terminal komutu.
if (process.argv.includes('--cli')) {
  // Tarayıcı dosyaları program klasörüne yazılmaz, açık pencerenin önbelleğiyle çakışmaz.
  app.setPath('sessionData', path.join(os.tmpdir(), 'fnatlas-cli'));
  app.disableHardwareAcceleration();
  void import('./cli.mjs' as string);
} else require('./app.cjs');
