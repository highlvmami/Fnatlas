import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

export const data = (...p: string[]): string => path.join(app.getPath('userData'), ...p);
export const readJson = <T>(file: string, fallback: T): T => {
  try {
    return JSON.parse(readFileSync(data(file), 'utf8')) as T;
  } catch {
    return fallback;
  }
};
/** Repo başına bir önbellek; pencere ve terminal komutu aynısını kullanır. */
export function repoDb(root: string): string {
  mkdirSync(data('repos'), { recursive: true });
  return data('repos', createHash('sha1').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 16) + '.db');
}
export const compilerPath = (): string =>
  app.isPackaged ? path.join(process.resourcesPath, 'tsc', 'tsc.exe') : path.join(app.getAppPath(), '../../node_modules/@typescript/typescript-win32-x64/lib/tsc.exe');
