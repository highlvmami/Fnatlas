import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { langOf } from './tree/ir.ts';
import { isCode } from './files.ts';

/** Birlikte derlenecek dosyalar ve ayarları. */
export interface Group {
  key: string;
  files: string[];
  options: Record<string, unknown>;
}

/** Yorumlu ve sonda virgüllü JSON. */
export function parseJsonc(text: string): unknown {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      const start = i++;
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
      out += text.slice(start, i + 1);
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
      if (i === 0) break;
    } else if (c === ',' && /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*[}\]]/.test(text.slice(i + 1, i + 2000))) {
      continue;
    } else out += c;
  }
  return JSON.parse(out.replace(/^\uFEFF/, ''));
}

const readJson = (p: string): Record<string, any> | null => {
  try {
    const v = parseJsonc(readFileSync(p, 'utf8'));
    return v && typeof v === 'object' ? (v as Record<string, any>) : null;
  } catch {
    return null;
  }
};
const posix = (p: string): string => p.replace(/\\/g, '/');
const inside = (root: string, p: string): boolean => !path.relative(root, p).startsWith('..') && !path.isAbsolute(path.relative(root, p));

type Paths = Record<string, string[]>;

/** tsconfig'den yalnızca adres eşlemeleri okunur. Eklenti, dönüştürücü ve benzeri çalıştırılabilir ayarlar bilerek alınmaz. */
function configPaths(root: string, file: string, depth = 0): Paths {
  const json = depth < 6 && inside(root, file) ? readJson(file) : null;
  if (!json) return {};
  const dir = path.dirname(file);
  const locate = (ref: string): string => {
    const p = path.resolve(dir, ref);
    return existsSync(p) && !p.endsWith('.json') ? path.join(p, 'tsconfig.json') : p.endsWith('.json') ? p : p + '.json';
  };
  let paths: Paths = {};
  for (const ext of [json.extends ?? []].flat()) if (typeof ext === 'string' && ext.startsWith('.')) paths = { ...paths, ...configPaths(root, locate(ext), depth + 1) };
  for (const ref of json.references ?? []) if (typeof ref?.path === 'string') paths = { ...configPaths(root, locate(ref.path), depth + 1), ...paths };
  const co = json.compilerOptions ?? {};
  const base = typeof co.baseUrl === 'string' ? path.resolve(dir, co.baseUrl) : dir;
  if (typeof co.baseUrl === 'string') paths['*'] = [posix(path.join(base, '*'))];
  for (const [k, v] of Object.entries(co.paths ?? {}))
    if (Array.isArray(v)) paths[k] = v.filter((x) => typeof x === 'string').map((x) => posix(path.resolve(base, x)));
  return paths;
}

/** Aynı repodaki paketler node_modules olmadan da bulunabilsin. */
function workspacePaths(root: string, files: string[]): Paths {
  const paths: Paths = {};
  const known = new Set(files);
  for (const f of files) {
    if (!f.endsWith('/package.json')) continue;
    const dir = path.posix.dirname(f);
    const json = readJson(path.join(root, f));
    if (typeof json?.name !== 'string') continue;
    const exp = json.exports;
    const dot = typeof exp === 'string' ? exp : exp?.['.'];
    const pick = (v: any): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(pick) : []);
    const entries = [json.source, ...pick(dot), json.module, json.main, 'src/index', 'index'].filter((x): x is string => typeof x === 'string');
    const target = entries
      .flatMap((e) => [e, e.replace(/(^|\/)(?:dist|lib|build|out)\//, '$1src/')])
      .flatMap((e) => [e, e.replace(/\.[cm]?js$/, '')])
      .flatMap((e) => [e, ...['.ts', '.tsx', '.js', '.jsx', '.mjs'].map((x) => e + x)])
      .map((e) => path.posix.join(dir, e))
      .find((e) => known.has(e) && isCode(e));
    if (target) paths[json.name] = [posix(path.join(root, target))];
    paths[json.name + '/*'] = [posix(path.join(root, dir, '*')), posix(path.join(root, dir, 'src/*'))];
  }
  return paths;
}

/** Tarayıcıda "/js/x.js" diye çağrılan dosyaların aranacağı klasörler. */
export function staticRoots(files: string[]): string[] {
  const roots = new Set<string>();
  for (const f of files) {
    if (/\.html?$/i.test(f)) roots.add(path.posix.dirname(f));
    const m = /^(.*?\/)?(public|static|www|wwwroot)\//.exec(f);
    if (m) roots.add((m[1] ?? '') + m[2]);
  }
  return [...roots].sort((a, b) => a.length - b.length).slice(0, 12);
}

/** Dosyaları en yakın tsconfig/jsconfig'e göre gruplar. */
export function groupFiles(root: string, files: string[]): Group[] {
  const configs = new Map<string, string>();
  for (const f of files) {
    const m = /^(?:(.*)\/)?(tsconfig|jsconfig)\.json$/.exec(f);
    if (m && (m[2] === 'tsconfig' || !configs.has(m[1] ?? ''))) configs.set(m[1] ?? '', f);
  }
  const shared: Paths = workspacePaths(root, files);
  // Ayar dosyası üretilmiş klasörde kaldığı için okunamayan yaygın kısaltmalar.
  const short = (key: string, target: string): void => { const list = (shared[key] ??= []); if (!list.includes(target)) list.push(target); };
  for (const f of files) {
    const kit = /^((?:.*\/)?)(?:svelte\.config\.[cm]?[jt]s|src\/routes\/(?:.*\/)?\+(?:page|layout)\.svelte)$/.exec(f);
    if (kit) for (const x of ['', '/*']) short('$lib' + x, posix(path.join(root, kit[1]!, 'src/lib' + x)));
    const vue = /^((?:.*\/)?)(vue|vite|nuxt)\.config\.[cm]?[jt]s$/.exec(f);
    if (vue && files.some((x) => x.startsWith(vue[1]!) && x.endsWith('.vue'))) for (const k of vue[2] === 'nuxt' ? ['@/*', '~/*'] : ['@/*']) for (const to of ['src/*', '*']) short(k, posix(path.join(root, vue[1]!, to)));
  }
  const roots = staticRoots(files);
  if (roots.length) shared['/*'] = roots.map((r) => posix(path.join(root, r, '*')));
  const byConfig = new Map<string, string[]>();
  for (const f of files) {
    if (!isCode(f) || langOf(f)) continue;
    let dir = path.posix.dirname(f);
    for (;;) {
      const key = configs.get(dir === '.' ? '' : dir);
      if (key || dir === '.') {
        const list = byConfig.get(key ?? '') ?? [];
        list.push(f);
        byConfig.set(key ?? '', list);
        break;
      }
      dir = path.posix.dirname(dir);
    }
  }
  return [...byConfig].map(([key, list]) => {
    const paths = { ...shared, ...(key ? configPaths(root, path.join(root, key)) : {}) };
    return {
      key,
      files: list,
      options: {
        allowJs: true, checkJs: false, noEmit: true, skipLibCheck: true, strict: true, allowImportingTsExtensions: true,
        module: 99 /* ESNext */, moduleResolution: 100 /* Bundler */, target: 99 /* ESNext */, jsx: 1 /* Preserve */, types: [],
        ...(Object.keys(paths).length ? { paths } : {}),
      },
    };
  });
}
