import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { git, isCode } from './files.ts';
import type { Graph } from './graph.ts';
import { fileOf, type SymbolNode } from './model.ts';
import { shortName } from './names.ts';

export const isTest = (f: string): boolean => isCode(f) && (/(?:^|\/)(?:__tests__|tests?|specs?|e2e)\//i.test(f) || /[._-](?:test|spec|e2e)\.[cm]?[jt]sx?$/i.test(f) || /(?:^|\/)test[._-][^/]*$/i.test(f));
const isSetup = (f: string): boolean => /(?:^|\/)\.[^/]+$|\.config\.[^/]+$|(?:^|\/)(?:gulpfile|gruntfile|service-?worker|sw)\.[^/]+$/i.test(f);
const callable = (s: SymbolNode | undefined): boolean => !!s && (s.kind === 'function' || s.kind === 'method' || s.kind === 'callback');

/**
 * Verilen yerlerden kullanım yönünde ulaşılan her şey. true: kesin bağlantılarla, false: arada olası bağlantı var.
 * Bir dosyaya ulaşmak, onun üst düzey kodunu da çalıştırır.
 */
export function reach(graph: Graph, starts: Iterable<string>, intoCallbacks = false, inner: (id: string) => boolean = () => true): Map<string, boolean> {
  const seen = new Map<string, boolean>();
  const visit = (certainOnly: boolean): void => {
    const queue = certainOnly ? [...starts] : [...seen.keys()];
    if (certainOnly) for (const s of queue) seen.set(s, true);
    const go = (id: string, sure: boolean): void => {
      if (seen.has(id) || (certainOnly && !sure)) return;
      seen.set(id, sure);
      queue.push(id);
    };
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]!, sure = seen.get(id)!;
      const own = graph.symbols.get(id);
      if (own) go(own.file, sure);
      else if (intoCallbacks) for (const s of graph.results.get(id)?.symbols ?? []) if (s.kind === 'callback') go(s.id, sure);
      for (const e of graph.uses(id)) if (!e.typeOnly) go(e.to, sure && e.certain);
      // Kullanılan değişkenin (nesnenin) içindeki fonksiyonlar kendi bağlantılarıyla aranır; iç fonksiyonlar dıştakiyle çalışır.
      if (own?.kind !== 'class' && own?.kind !== 'variable') for (const k of graph.childrenOf(id)) if (inner(k)) go(k, false);
    }
  };
  visit(true);
  visit(false);
  return seen;
}

const testsOf = (graph: Graph): string[] => [...graph.results.keys()].filter(isTest);

/** Testlerden ulaşılan kod. Gerçek kapsama değildir: "bir testten buraya yol var" demektir. */
export function testedBy(graph: Graph): Map<string, boolean> {
  const tests = testsOf(graph);
  return reach(graph, tests.flatMap((f) => [f, ...graph.results.get(f)!.symbols.map((s) => s.id)]));
}

export interface Unused {
  id: string;
  /** file: hiçbir yerden içe aktarılmıyor, never: adı hiç geçmiyor, dead: yalnızca kullanılmayan koddan geçiyor. */
  why: 'file' | 'never' | 'dead';
  lines: number;
}

/** package.json, HTML ve ayar dosyalarından çalışmanın başladığı dosyalar. */
export function entries(root: string, graph: Graph, source: (f: string) => string | null): { files: Set<string>; libraries: Set<string> } {
  const files = new Set<string>(), libraries = new Set<string>();
  const all = [...graph.results.keys()];
  const known = new Set(all.filter(isCode));
  const find = (dir: string, ref: string): string | null => {
    const p = path.posix.join(dir, ref), stem = p.replace(/\.[cm]?js$/, '');
    for (const base of [p, stem, p.replace(/(^|\/)(?:dist|lib|build|out)\//, '$1src/'), stem.replace(/(^|\/)(?:dist|lib|build|out)\//, '$1src/')])
      for (const x of ['', '.ts', '.tsx', '.js', '.mjs', '.cjs', '/index.ts', '/index.js']) if (known.has(base + x)) return base + x;
    return null;
  };
  const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
  for (const f of all) {
    if (/(?:^|\/)package\.json$/.test(f)) {
      let json: any;
      try {
        json = JSON.parse(readFileSync(path.join(root, f), 'utf8'));
      } catch {
        continue;
      }
      const dir = path.posix.dirname(f);
      const main = [json.main, json.module, json.browser, json.types, ...strings(json.exports)].filter((x): x is string => typeof x === 'string');
      for (const m of main.length ? main : ['index']) {
        const t = find(dir, m);
        if (t) (files.add(t), libraries.add(t));
      }
      for (const b of strings(json.bin)) { const t = find(dir, b); if (t) files.add(t); }
      for (const cmd of strings(json.scripts)) for (const w of cmd.split(/[\s"'=]+/)) if (/[\w-]/.test(w) && !w.startsWith('-')) { const t = /[./]/.test(w) ? find(dir, w) : null; if (t) files.add(t); }
    } else if (/\.html?$/i.test(f)) for (const e of graph.uses(f)) files.add(fileOf(e.to));
    else if (isCode(f) && (isTest(f) || isSetup(f))) files.add(f);
  }
  // Derleme betiklerinde ve ayar dosyalarında yolu yazılı dosyalar (ör. entryPoints: 'src/ui.ts').
  const seen = new Set<string>();
  for (const f of [...files, ...all.filter((x) => /\.(?:json|ya?ml|toml)$/i.test(x))]) {
    if (seen.has(f) || isTest(f)) continue;
    seen.add(f);
    for (const m of (source(f) ?? '').matchAll(/['"`\s]((?:\.{1,2}\/)?[\w@.-]+(?:\/[\w@.-]+)+\.[cm]?[jt]sx?)['"`\s]/g))
      for (const dir of new Set(['.', path.posix.dirname(f), path.posix.dirname(path.posix.dirname(f))])) {
        const t = path.posix.join(dir, m[1]!);
        if (known.has(t)) files.add(t);
      }
  }
  return { files, libraries };
}

/** Hiçbir başlangıçtan ulaşılamayan kod. Yalnızca öneridir; dinamik kullanım görülemez. */
export function unused(root: string, graph: Graph, source: (f: string) => string | null): Unused[] {
  const { files, libraries } = entries(root, graph, source);
  if (!files.size) return [];
  const starts = new Set(files);
  // Dışa açık paketin verdiği her ad kullanılıyor sayılır.
  const open = [...libraries], seenLib = new Set(open);
  for (let i = 0; i < open.length; i++) {
    for (const s of graph.results.get(open[i]!)?.symbols ?? []) if (s.exported) starts.add(s.id);
    for (const e of graph.uses(open[i]!)) if (e.reexport && !seenLib.has(e.to)) (seenLib.add(e.to), open.push(e.to));
  }
  // Bir addan söz edilen yerler: bağlantısı çözülemeyen kullanımları kaçırmamak için.
  const words = new Map<string, Set<string>>();
  for (const f of graph.results.keys()) {
    if (!isCode(f) && !/\.(?:html?|vue|svelte)$/i.test(f)) continue;
    for (const w of new Set(source(f)?.match(/[\w$]+/g) ?? [])) {
      const at = words.get(w);
      if (at) at.add(f);
      else words.set(w, new Set([f]));
    }
  }
  const within = (s: SymbolNode, name: string): number => (source(s.file)?.match(new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')) ?? []).length;
  const short = (s: SymbolNode): string => shortName(s.name).replace(/~\d+$/, '');
  const others = (s: SymbolNode): string[] => [...(words.get(short(s)) ?? [])].filter((x) => x !== s.file);
  const users = (s: SymbolNode): number => graph.usedBy(s.id).filter((e) => e.kind !== 'import').length;
  const inherits = (id: string): boolean => {
    const c = graph.symbols.get(id);
    return c?.kind === 'class' && /\b(?:extends|implements)\b/.test((source(c.file)?.split('\n').slice(c.line - 1, c.line + 2).join(' ') ?? '').split('{')[0]!);
  };
  /** Bağlantısı yok ama kullanılmadığı da söylenemez: çerçevenin çağırdığı yöntemler, yalnızca adla geçen kullanımlar. */
  const excused = (s: SymbolNode): boolean => {
    const name = short(s);
    if (s.kind === 'member' || s.kind === 'callback' || name === 'default' || name === 'constructor') return true;
    if (s.kind === 'type') return users(s) > 0;
    if (s.parent) return others(s).length > 0 || within(s, name) > 1 || inherits(s.parent);
    return !users(s) && (others(s).some((x) => !isCode(x)) || (s.kind === 'variable' && within(s, name) > 1));
  };
  const inner = (id: string): boolean => excused(graph.symbols.get(id)!);
  let live = reach(graph, starts, true, inner);
  // Kullanılan bir sınıfın bağlantısı bulunamayan yöntemleri de çalışıyor sayılır; çağırdıkları boşta görünmesin.
  for (let grew = true; grew; ) {
    grew = false;
    for (const s of graph.symbols.values()) if (!live.has(s.id) && live.has(s.file) && (!s.parent || live.has(s.parent)) && s.kind !== 'type' && s.kind !== 'member' && !starts.has(s.id) && excused(s)) (starts.add(s.id), (grew = true));
    if (grew) live = reach(graph, starts, true, inner);
  }
  const out: Unused[] = [];
  for (const r of graph.results.values()) {
    const f = r.file.path;
    if (!isCode(f) || !r.file.analyzed || isTest(f)) continue;
    if (!live.has(f)) {
      const from = graph.usedBy(f).filter((e) => e.kind === 'import');
      if (!from.some((e) => e.typeOnly && live.has(fileOf(e.from)))) out.push({ id: f, why: from.length ? 'dead' : 'file', lines: r.file.lines });
      continue;
    }
    // İçi boşta olan bir şeyin parçaları ayrıca yazılmaz.
    for (const s of r.symbols) if (!live.has(s.id) && (!s.parent || live.has(s.parent)) && !excused(s)) out.push({ id: s.id, why: users(s) ? 'dead' : 'never', lines: s.endLine - s.line + 1 });
  }
  return out.sort((a, b) => b.lines - a.lines);
}

export interface Cycle {
  files: string[];
  /** Halkayı oluşturan en kısa yol; ilk dosya sonda yinelenmez. */
  loop: string[];
}

/** Birbirini döngüsel içe aktaran dosyalar (Tarjan). Yalnızca tür alan içe aktarmalar sayılmaz. */
export function cycles(graph: Graph): Cycle[] {
  const next = (f: string): string[] => graph.uses(f).filter((e) => e.kind === 'import' && !e.typeOnly).map((e) => e.to);
  const index = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], on = new Set<string>(), out: Cycle[] = [];
  for (const root of graph.results.keys()) {
    if (index.has(root)) continue;
    const work: { f: string; to: string[]; i: number }[] = [];
    const enter = (f: string): void => {
      index.set(f, index.size);
      low.set(f, index.get(f)!);
      stack.push(f);
      on.add(f);
      work.push({ f, to: next(f), i: 0 });
    };
    enter(root);
    while (work.length) {
      const w = work.at(-1)!;
      if (w.i < w.to.length) {
        const t = w.to[w.i++]!;
        if (!index.has(t)) enter(t);
        else if (on.has(t)) low.set(w.f, Math.min(low.get(w.f)!, index.get(t)!));
        continue;
      }
      work.pop();
      const up = work.at(-1);
      if (up) low.set(up.f, Math.min(low.get(up.f)!, low.get(w.f)!));
      if (low.get(w.f) !== index.get(w.f)) continue;
      const group: string[] = [];
      for (let f = ''; f !== w.f; ) (f = stack.pop()!), on.delete(f), group.push(f);
      if (group.length > 1) out.push({ files: group.sort(), loop: shortest(group, next) });
    }
  }
  return out.sort((a, b) => b.files.length - a.files.length);
}
function shortest(group: string[], next: (f: string) => string[]): string[] {
  const inside = new Set(group);
  let best: string[] = [];
  for (const start of group.slice(0, 200)) {
    const prev = new Map<string, string | null>([[start, null]]), queue = [start];
    search: for (let i = 0; i < queue.length; i++)
      for (const t of next(queue[i]!)) {
        if (t === start) {
          const loop: string[] = [];
          for (let f: string | null = queue[i]!; f; f = prev.get(f) ?? null) loop.unshift(f);
          if (!best.length || loop.length < best.length) best = loop;
          break search;
        }
        if (inside.has(t) && !prev.has(t)) (prev.set(t, queue[i]!), queue.push(t));
      }
    if (best.length === 2) break;
  }
  return best;
}

/** Son bir yılda her dosyanın geçtiği commit sayısı. Git yoksa boş. */
export async function churn(root: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  try {
    for (const f of (await git(root, ['log', '--since=1.year', '--no-merges', '--no-renames', '--relative', '--name-only', '--format=', '-z'])).split('\0')) {
      const name = f.replace(/^\n+/, '');
      if (name) out[name] = (out[name] ?? 0) + 1;
    }
  } catch {
    /* git yok ya da hiç commit yok */
  }
  return out;
}

export interface TestRun {
  runner: 'vitest' | 'jest' | 'node';
  /** Repo köküne göre çalışma klasörü. */
  cwd: string;
  /** node.exe'ye verilecek değerler. */
  args: string[];
  files: string[];
}

/** Test dosyalarını paketlerine göre ayırıp nasıl çalıştırılacaklarını bulur. Hiçbir şey çalıştırmaz. */
export function testRuns(root: string, tests: string[]): { runs: TestRun[]; unknown: string[] } {
  const groups = new Map<string, TestRun>(), unknown: string[] = [];
  const read = (dir: string): any => {
    try {
      return JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8'));
    } catch {
      return null;
    }
  };
  for (const f of tests) {
    let run: TestRun | null = null;
    for (let dir = path.posix.dirname(f); !run; dir = path.posix.dirname(dir)) {
      const json = read(dir);
      const script = String(json?.scripts?.test ?? '');
      const bin = (p: string): string | null => {
        for (let d = dir; ; d = path.posix.dirname(d)) {
          if (existsSync(path.join(root, d, 'node_modules', p))) return path.join(root, d, 'node_modules', p);
          if (d === '.') return null;
        }
      };
      const vitest = json && (/\bvitest\b/.test(script) || json.devDependencies?.vitest) ? bin('vitest/vitest.mjs') : null;
      const jest = json && (/\bjest\b/.test(script) || json.devDependencies?.jest) ? bin('jest/bin/jest.js') : null;
      const node = /\bnode(?:\.exe)?\s+((?:--?[\w-]+(?:=\S+|\s+(?!-)\S+(?=\s+--test))?\s+)*)--test\b/.exec(script);
      if (vitest) run = { runner: 'vitest', cwd: dir, args: [vitest, 'run'], files: [] };
      else if (jest) run = { runner: 'jest', cwd: dir, args: [jest, '--runTestsByPath'], files: [] };
      else if (node) run = { runner: 'node', cwd: dir, args: [...node[1]!.split(/\s+/).filter(Boolean), '--test'], files: [] };
      if (dir === '.') break;
    }
    if (!run) unknown.push(f);
    else {
      const key = `${run.runner}\n${run.cwd}`;
      if (!groups.has(key)) groups.set(key, run);
      groups.get(key)!.files.push(path.posix.relative(run.cwd === '.' ? '' : run.cwd, f));
    }
  }
  return { runs: [...groups.values()].map((r) => ({ ...r, args: [...r.args, ...r.files] })), unknown };
}

export { callable, testsOf };
