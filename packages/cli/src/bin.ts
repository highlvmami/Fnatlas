#!/usr/bin/env node
// Geliştirirken: node packages/cli/src/bin.ts risk
import { run } from './cli.ts';

process.exitCode = await run(process.argv.slice(2), {
  version: 'geliştirme', cwd: process.cwd(), lang: 'tr', color: !!process.stdout.isTTY, out: (s) => console.log(s), err: (s) => console.error(s),
});
