import { mkdirSync } from 'node:fs';
import { createVSIX } from '@vscode/vsce';
import { build } from 'esbuild';

const cwd = import.meta.dirname, out = `${cwd}/dist/fnatlas-vscode.vsix`;
mkdirSync(`${cwd}/dist`, { recursive: true });
await build({ entryPoints: ['src/extension.ts'], outfile: 'dist/extension.cjs', absWorkingDir: cwd, bundle: true, minify: true, platform: 'node', target: 'node22', format: 'cjs', external: ['vscode'], logLevel: 'warning' });
await createVSIX({ cwd, packagePath: out, dependencies: false });
