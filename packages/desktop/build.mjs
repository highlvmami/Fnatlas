import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const prod = process.argv.includes('--prod');
const root = import.meta.dirname;
const common = { bundle: true, minify: prod, sourcemap: prod ? false : 'inline', absWorkingDir: root, logLevel: 'warning', legalComments: 'none', metafile: true };
rmSync(`${root}/dist`, { recursive: true, force: true });
mkdirSync(`${root}/dist/ui`, { recursive: true });
const built = await Promise.all([
  build({ ...common, entryPoints: { main: 'src/main/main.ts', app: 'src/main/app.ts', preload: 'src/main/preload.ts' }, outdir: 'dist', outExtension: { '.js': '.cjs' }, platform: 'node', target: 'node24', format: 'cjs', external: ['electron', './app.cjs', './cli.mjs'] }),
  build({ ...common, entryPoints: { worker: 'src/main/worker.ts', cli: 'src/main/cli.ts' }, outdir: 'dist', outExtension: { '.js': '.mjs' }, platform: 'node', target: 'node24', format: 'esm', external: ['electron'], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url); const __filename = import.meta.filename;" } }),
  // Kaydedilen programa eklenir; kullanıcının kendi Node sürümünde çalışır.
  build({ ...common, minify: true, sourcemap: false, entryPoints: { recorder: '../core/src/recorder.ts' }, outdir: 'dist', outExtension: { '.js': '.mjs' }, platform: 'node', target: 'node20', format: 'esm' }),
  // Paylaşılan HTML dosyasının içine konan salt okunur harita.
  build({ ...common, minify: true, sourcemap: false, entryPoints: { page: 'src/ui/page.ts' }, outdir: 'dist/ui', platform: 'browser', target: ['chrome111', 'firefox115', 'safari16.4'], format: 'iife', loader: { '.json': 'json' } }),
  build({ ...common, entryPoints: { app: 'src/ui/app.ts', mini: 'src/ui/mini.ts', style: 'src/ui/style.css' }, outdir: 'dist/ui', platform: 'browser', target: 'chrome148', format: 'esm', loader: { '.json': 'json' } }),
]);
for (const f of ['index.html', 'mini.html']) cpSync(`${root}/src/ui/${f}`, `${root}/dist/ui/${f}`);
// Python, Go ve C# ayrıştırıcıları.
for (const f of ['tree-sitter', 'tree-sitter-python', 'tree-sitter-go', 'tree-sitter-c-sharp']) cpSync(`${root}/../../node_modules/@vscode/tree-sitter-wasm/wasm/${f}.wasm`, `${root}/dist/dil/${f}.wasm`);
cpSync(`${root}/build/icon.ico`, `${root}/dist/icon.ico`);

// Pakete giren açık kaynak kütüphanelerin lisansları programla birlikte dağıtılır.
const packages = new Set(built.flatMap((b) => Object.keys(b.metafile.inputs)).flatMap((f) => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(f)?.[1] ?? []));
const licences = [...packages].sort().map((p) => {
  const dir = `${root}/${p}`, info = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
  const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  return `${info.name} ${info.version} (${info.license ?? 'lisans belirtilmemiş'})\n\n${file && existsSync(`${dir}/${file}`) ? readFileSync(`${dir}/${file}`, 'utf8').trim() : ''}`;
});
writeFileSync(`${root}/dist/THIRD_PARTY_LICENSES.txt`, licences.join(`\n\n${'-'.repeat(70)}\n\n`) + '\n');
