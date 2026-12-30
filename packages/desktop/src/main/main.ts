// Aynı program iki işe yarar: harita penceresi ve "fnatlas" terminal komutu.
if (process.argv.includes('--cli')) void import('./cli.mjs' as string);
else require('./app.cjs');
