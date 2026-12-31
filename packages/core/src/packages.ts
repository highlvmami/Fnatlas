import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import type { Graph } from './graph.ts';
import { lex } from './lex.ts';
import { isCode } from './names.ts';
import { langOf } from './tree/ir.ts';

export interface Pack {
  name: string;
  /** Bildiren package.json. */
  file: string;
  kind: 'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies';
  /** İçe aktaran dosyalar. */
  users: string[];
  /** imported: içe aktarılıyor, mentioned: betikte ya da ayarda adı geçiyor, unused: hiç görünmüyor (olası). */
  state: 'imported' | 'mentioned' | 'unused';
}
export interface PackReport {
  packs: Pack[];
  /** Kullanılan ama hiçbir package.json'da yazmayan paketler. */
  missing: { name: string; users: string[] }[];
}

const BUILTIN = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
/** `@a/b/c` → `@a/b`, `lodash/fp` → `lodash`; göreli ve takma adlı yollar null. */
const base = (s: string): string | null => (/^(?:[a-z0-9~][\w.~-]*|@[a-z0-9~][\w.~-]*\/[\w.~-]+)(?:\/.*)?$/i.test(s) && !/^(?:https?|data|node|bun|virtual):/.test(s) ? s.split('/').slice(0, s.startsWith('@') ? 2 : 1).join('/') : null);

/** Dosyaların içe aktardığı dış paketler ve satırları. */
export function imports(graph: Graph, source: (f: string) => string | null): Map<string, [string, number][]> {
  const out = new Map<string, [string, number][]>();
  for (const f of graph.results.keys()) {
    if (!isCode(f) || langOf(f)) continue;
    const l = lex(f, source(f) ?? ''), seen = new Map<string, number>(), t = l.text;
    for (const [i, raw] of l.raw) {
      const call = t[i - 1] === '(' && (t[i - 2] === 'import' || t[i - 2] === 'require' || (t[i - 2] === 'resolve' && t[i - 4] === 'require'));
      if (t[i] !== '"' || !(call || t[i - 1] === 'from' || t[i - 1] === 'import')) continue;
      const name = base(raw.slice(1, -1));
      if (name && !BUILTIN.has(name) && !seen.has(name)) seen.set(name, l.line[i]!);
    }
    if (seen.size) out.set(f, [...seen]);
  }
  return out;
}

export function packages(root: string, graph: Graph, source: (f: string) => string | null, used = imports(graph, source)): PackReport {
  const files = [...graph.results.keys()], homes = new Map<string, any>();
  for (const f of files)
    if (/(?:^|\/)package\.json$/.test(f))
      try { homes.set(path.posix.dirname(f), JSON.parse(source(f) ?? '')); } catch { /* bozuk ya da yarım yazılmış */ }
  if (!homes.size) return { packs: [], missing: [] };
  const up = (f: string): string[] => { const out: string[] = []; for (let d = path.posix.dirname(f); ; d = path.posix.dirname(d)) { if (homes.has(d)) out.push(d); if (d === '.') return out; } };
  const KINDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;
  const declares = (d: string, name: string): boolean => KINDS.some((k) => homes.get(d)?.[k]?.[name] !== undefined);
  const local = new Set([...homes.values()].flatMap((h) => (typeof h?.name === 'string' ? [h.name] : [])));
  const packs: Pack[] = [], missing = new Map<string, Set<string>>();
  const by = new Map<string, Map<string, Set<string>>>();
  for (const [f, list] of used) {
    const chain = up(f);
    for (const [name] of list) {
      const home = chain.find((d) => declares(d, name)) ?? null;
      if (home === null) {
        // Takma adlar (tsconfig paths, "#imports") ve deponun kendi paketleri eksik sayılmaz.
        if (chain.length && !/(?:^|\/)fixtures?\//.test(f) && !local.has(name) && !name.startsWith('~') && outside(f, name, files)) (missing.get(name) ?? missing.set(name, new Set()).get(name)!).add(f);
        continue;
      }
      if (!by.has(home)) by.set(home, new Map());
      const m = by.get(home)!;
      (m.get(name) ?? m.set(name, new Set()).get(name)!).add(f);
    }
  }
  const configs = files.filter((f) => /(?:^|\/)(?:\.[^/]+|[^/]*\.config\.[^/]+|tsconfig[^/]*\.json|[^/]*\.(?:html?|ya?ml|css|scss|less))$/i.test(f) || /(?:^|\/)scripts?\//.test(f) || /\.(?:mjs|cjs)$/.test(f));
  for (const [dir, json] of homes) {
    const { dependencies: _a, devDependencies: _b, peerDependencies: _c, optionalDependencies: _d, name: _n, ...rest } = json ?? {};
    const inDir = (f: string): boolean => dir === '.' || f.startsWith(dir + '/');
    const text = JSON.stringify(rest) + '\n' + configs.filter(inDir).map((f) => source(f) ?? '').join('\n') + '\n' + [...homes].filter(([d]) => d !== dir && inDir(d + '/')).map(([, h]) => JSON.stringify(h?.scripts ?? {})).join('\n');
    const says = (s: string, where = text): boolean => new RegExp(`(?:(?<![\\w@/.-])|(?<=node_modules/))${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(where);
    // Kodda yol ya da metin olarak geçiyorsa (ör. node_modules/x/dosya) kullanılmıyor denmez.
    const near = (name: string): boolean => files.some((f) => isCode(f) && inDir(f) && (source(f) ?? '').includes(name));
    for (const kind of KINDS)
      for (const name of Object.keys(json?.[kind] ?? {}).sort()) {
        if (packs.some((p) => p.name === name && p.file === path.posix.join(dir, 'package.json'))) continue;
        const users = [...(by.get(dir)?.get(name) ?? [])].sort();
        // @types/x, x kullanılıyorsa; @types/node her zaman kullanılıyor sayılır.
        const typed = /^@types\/(.+)$/.exec(name)?.[1]?.replace('__', '/'), target = typed && (typed.includes('/') ? `@${typed}` : typed);
        const bins = (): string[] => {
          try {
            const own = [dir, '.'].map((d) => path.join(root, d, 'node_modules', name, 'package.json')).find((p) => existsSync(p));
            const bin = own && JSON.parse(readFileSync(own, 'utf8')).bin;
            return bin && typeof bin === 'object' ? Object.keys(bin) : [];
          } catch {
            return [];
          }
        };
        const needed = kind === 'peerDependencies' || (target && (target === 'node' || [...used.values()].some((l) => l.some(([n]) => n === target)) || declares(dir, target))) || /^(?:typescript|tslib|react-dom|@babel\/runtime)$/.test(name) || local.has(name);
        packs.push({ name, file: path.posix.join(dir, 'package.json'), kind, users, state: users.length ? 'imported' : needed || says(name) || bins().some((x) => says(x)) || near(name) ? 'mentioned' : 'unused' });
      }
  }
  return { packs, missing: [...missing].map(([name, users]) => ({ name, users: [...users].sort() })).sort((a, b) => (a.name < b.name ? -1 : 1)) };
}
/** `components/x` gibi kökten yazılmış yollar paket değildir. */
const outside = (f: string, name: string, files: string[]): boolean => {
  const first = name.split('/')[0]!, top = f.split('/')[0]!;
  return !files.some((x) => x.startsWith(first + '/') || x.startsWith(`${top}/${first}/`) || x.startsWith(`src/${first}`) || x.startsWith(`${top}/src/${first}`));
};
