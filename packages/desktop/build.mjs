import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

const prod = process.argv.includes('--prod');
const root = import.meta.dirname;
const common = { bundle: true, minify: prod, sourcemap: prod ? false : 'inline', absWorkingDir: root, logLevel: 'warning', legalComments: 'none' };
rmSync(`${root}/dist`, { recursive: true, force: true });
mkdirSync(`${root}/dist/ui`, { recursive: true });
await Promise.all([
  build({ ...common, entryPoints: { main: 'src/main/main.ts', preload: 'src/main/preload.ts' }, outdir: 'dist', outExtension: { '.js': '.cjs' }, platform: 'node', target: 'node24', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: { worker: 'src/main/worker.ts' }, outdir: 'dist', outExtension: { '.js': '.mjs' }, platform: 'node', target: 'node24', format: 'esm', external: ['electron'], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } }),
  build({ ...common, entryPoints: { app: 'src/ui/app.ts', style: 'src/ui/style.css' }, outdir: 'dist/ui', platform: 'browser', target: 'chrome148', format: 'esm', loader: { '.json': 'json' } }),
]);
cpSync(`${root}/src/ui/index.html`, `${root}/dist/ui/index.html`);
cpSync(`${root}/build/icon.ico`, `${root}/dist/icon.ico`);
