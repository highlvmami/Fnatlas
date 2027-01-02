import { existsSync, readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { reach } from './reach.ts';
import { git, isShown } from './files.ts';
import { parseLcov, type Coverage } from './lcov.ts';
import type { Graph } from './graph.ts';
import { fileOf, type SymbolNode } from './model.ts';
import { isCode, isTest, shortName } from './names.ts';
import { langOf } from './tree/ir.ts';

const isSetup = (f: string): boolean => /(?:^|\/)\.[^/]+$|\.config\.[^/]+$|(?:^|\/)(?:gulpfile|gruntfile|service-?worker|sw)\.[^/]+$|(?:^|\/)(?:\+(?:page|layout|server|error)[^/]*|hooks(?:\.\w+)+|app\.vue|error\.vue)$|(?:^|\/)(?:pages|layouts|middleware|plugins)\/.*\.vue$/i.test(f);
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
  treeEntries(graph, source, files, libraries);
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

const MARKUP = /\.(?:html?|vue|svelte|a?xaml|razor|cshtml)$/i;
const GOKNOWN = /^(?:String|GoString|Error|Unwrap|Is|As|Format|Read|Write|Close|Seek|ReadFrom|WriteTo|Len|Less|Swap|Push|Pop|Scan|Value|ServeHTTP|RoundTrip|(?:Unm|M)arshal\w*|Set|Type|init|main)$/;
/** Çerçevenin ya da dilin kendisinin çağırdığı tanımlar: süslenmiş, geçersiz kılınan, özel adlı. */
function called(s: SymbolNode, name: string, source: (f: string) => string | null): boolean {
  const lines = source(s.file)?.split('\n') ?? [], own = lines[s.line - 1] ?? '', above = lines[s.line - 2] ?? '';
  switch (langOf(s.file)) {
    case 'python': return /^__\w+__$/.test(name) || /^\s*@/.test(own) || /^\s*@/.test(above);
    case 'go': return GOKNOWN.test(name) || /^\/\/(?:export|go:)/.test(above);
    default: return /^\s*\[/.test(own) || /^\s*\[|\]\s*$/.test(above) || /\b(?:override|extern|operator)\b/.test(own) || /^(?:Main|Dispose|DisposeAsync|GetEnumerator|MoveNext|Current|Deconstruct|GetAwaiter)$/.test(name) || (/^[GS]et[A-Z]/.test(name) && /\bstatic\b.*\(\s*DependencyObject\b/.test(own));
  }
}
/** Python, Go ve C#'ta çalışmanın başladığı dosyalar ve dışa açık kütüphaneler. */
function treeEntries(graph: Graph, source: (f: string) => string | null, files: Set<string>, libraries: Set<string>): void {
  const all = [...graph.results.values()].filter((r) => langOf(r.file.path)), of = (l: string) => all.filter((r) => langOf(r.file.path) === l);
  if (!all.length) return;
  const has = (r: (typeof all)[number], n: RegExp): boolean => r.symbols.some((s) => n.test(s.name));
  const names = [...graph.results.keys()], text = (re: RegExp): string => names.filter((f) => re.test(f)).map((f) => source(f) ?? '').join('\n');
  const go = of('go');
  let program = false;
  for (const r of go) if (has(r, /^(?:main|init)(?:~\d+)?$/)) (files.add(r.file.path), (program ||= has(r, /^main$/)));
  if (!program) for (const r of go) if (!/(?:^|\/)internal\//.test(r.file.path)) libraries.add(r.file.path);

  const cs = of('csharp'), projects = text(/\.csproj$/i), app = /<OutputType>\s*(?:Win)?Exe|Sdk\.Web|Sdk\.Worker/i.test(projects);
  const shown = new Set(cs.length ? (text(/\.(?:a?xaml|razor|cshtml|csproj|manifest)$/i).match(/\w+/g) ?? []).flatMap((w) => [w, `${w}Extension`]) : []);
  for (const r of cs) {
    const f = r.file.path;
    if (/(?:^|\/)Program\.cs$|\.(?:a?xaml|razor|cshtml)\.cs$/i.test(f) || has(r, /(?:^|\.)Main$|^IsExternalInit$/) || r.symbols.some((s) => !s.parent && shown.has(s.name)) || graph.uses(f).some((e) => e.kind === 'call')) files.add(f);
    if (cs.length && !app) libraries.add(f);
  }

  const py = of('python');
  if (!py.length) return;
  const setup = text(/(?:^|\/)(?:pyproject\.toml|setup\.(?:cfg|py))$/), scripts = /\[project\.(?:gui-)?scripts\]|console_scripts|\[tool\.poetry\.scripts\]/.test(setup);
  const src = new Map(py.map((r) => [r.file.path, source(r.file.path) ?? '']));
  // Adı metin olarak yazılıp çalışırken yüklenen modüller ("paket.modul:app" gibi).
  const spoken = new Set([...src.values(), setup, text(/(?:^|\/)(?:Dockerfile|Procfile)[^/]*$|\.(?:ya?ml|toml|bat|cmd|ps1|sh|spec|iss)$/i)].flatMap((t) => [...t.matchAll(/["'\s=]([A-Za-z_]\w*(?:\.\w+)+)(?=["':\s])/g)].map((m) => m[1]!)));
  const paths = text(/(?:^|\/)(?:Dockerfile|Procfile|package\.json)[^/]*$|\.(?:ya?ml|toml|bat|cmd|ps1|sh|spec|iss)$/i);
  // Klasördeki modülleri adını yazmadan yükleyen kod varsa, içe aktarılmayan modüller de açılıyor olabilir.
  const dynamic = [...src.values()].some((t) => /\biter_modules\(|\bimport_module\(\s*(?!['"])/.test(t));
  for (const [f, t] of src) {
    const mod = f.replace(/^(?:src|lib)\//, '').replace(/(?:\/__init__)?\.py$/, '').replace(/\//g, '.'), base = f.slice(f.lastIndexOf('/') + 1);
    if (/^if\s+__name__\s*==/m.test(t) || /^#!/.test(t) || /^(?:__main__|setup|manage|conftest|wsgi|asgi|noxfile|tasks)\.py$/.test(base) || (mod.includes('.') && spoken.has(mod)) || paths.includes(base)) files.add(f);
    else if (dynamic && !graph.usedBy(f).some((e) => e.kind === 'import') && src.has(f.replace(/(?:\/__init__)?\.py$/, '').replace(/[^/]+$/, '__init__.py'))) files.add(f);
    else if (!graph.usedBy(f).length && graph.uses(f).some((e) => e.kind === 'call')) files.add(f);
    if (setup && !scripts && /(?:^|\/)__init__\.py$/.test(f) && !graph.usedBy(f).some((e) => e.kind === 'import' && !isTest(fileOf(e.from)))) libraries.add(f);
  }
}

/** Hiçbir başlangıçtan ulaşılamayan kod. Yalnızca öneridir; dinamik kullanım görülemez. */
export function unused(root: string, graph: Graph, source: (f: string) => string | null): Unused[] {
  const { files, libraries } = entries(root, graph, source);
  if (!files.size) return [];
  const starts = new Set(files);
  // C# ve Go dosyalarının kendi başına çalışan kodu yoktur; başlangıç dosyasındaki türler ve işlevler çalışıyor sayılır.
  for (const f of files) if (langOf(f) === 'csharp' || isTest(f)) for (const s of graph.results.get(f)!.symbols) if (langOf(f) && (isTest(f) || !s.parent || s.name.endsWith('.Main'))) starts.add(s.id);
  for (const f of files) if (langOf(f) === 'go') for (const s of graph.results.get(f)!.symbols) if (/^(?:main|init)(?:~\d+)?$/.test(s.name)) starts.add(s.id);
  // Dışa açık paketin verdiği her ad kullanılıyor sayılır.
  const open = [...libraries], seenLib = new Set(open);
  for (let i = 0; i < open.length; i++) {
    for (const s of graph.results.get(open[i]!)?.symbols ?? []) if (s.exported) starts.add(s.id);
    for (const e of graph.uses(open[i]!)) if (e.reexport && !seenLib.has(e.to)) (seenLib.add(e.to), open.push(e.to));
  }
  // Bir addan söz edilen yerler: bağlantısı çözülemeyen kullanımları kaçırmamak için.
  const words = new Map<string, Set<string>>();
  for (const f of graph.results.keys()) {
    if (!isCode(f) && !MARKUP.test(f)) continue;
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
  const head = (s: SymbolNode): string => source(s.file)?.split('\n').slice(s.line - 1, s.line + 3).join(' ') ?? '';
  const inherits = (id: string): boolean => {
    const c = graph.symbols.get(id);
    if (c && langOf(c.file)) return new RegExp(langOf(c.file) === 'python' ? `class\\s+${short(c)}\\s*\\(\\s*[^)\\s]` : `\\b${short(c)}\\b[^{;]*:`).test(head(c));
    return c?.kind === 'class' && /\b(?:extends|implements)\b/.test((source(c.file)?.split('\n').slice(c.line - 1, c.line + 2).join(' ') ?? '').split('{')[0]!);
  };
  /** Bağlantısı yok ama kullanılmadığı da söylenemez: çerçevenin çağırdığı yöntemler, yalnızca adla geçen kullanımlar. */
  const excused = (s: SymbolNode): boolean => {
    const name = short(s);
    if (s.kind === 'member' || s.kind === 'callback' || name === 'default' || name === 'constructor') return true;
    if (langOf(s.file) && called(s, name, source)) return true;
    // Python'da atamanın sağı dosya çalışınca çalışır; ada yazıyla ulaşılıyor olabilir.
    if (langOf(s.file) === 'python' && !s.parent && ((s.kind === 'variable' && graph.uses(s.id).some((e) => e.kind === 'call')) || (!users(s) && others(s).length > 0))) return true;
    // Uzantı yöntemleri ve bölünmüş sınıflar: içindeki kullanılıyorsa kendisi de kullanılıyordur.
    if (langOf(s.file) === 'csharp' && s.kind === 'class' && graph.childrenOf(s.id).some((k) => users(graph.symbols.get(k)!) > 0)) return true;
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
    // Yalnızca açıklama, paket adı ya da genel ayar taşıyan dosyalar.
    if (langOf(f) && !r.symbols.length && !live.has(f)) continue;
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

/** Son commit'ten beri değişen dosyalar. Git yoksa ya da henüz commit yoksa boş. */
export async function dirty(root: string, repos?: string[] | null): Promise<string[]> {
  if (repos) return (await Promise.all(repos.map(async (r) => (await dirty(path.join(root, r))).map((f) => `${r}/${f}`)))).flat().sort();
  const list = async (args: string[]): Promise<string[]> => (await git(root, args)).split('\0').filter(Boolean);
  try {
    const all = [...(await list(['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--relative', 'HEAD', '--'])), ...(await list(['ls-files', '-z', '--others', '--exclude-standard']))];
    return [...new Set(all)].filter(isShown).sort();
  } catch {
    return [];
  }
}

export interface CoverageReport {
  /** Okunan rapor dosyaları. */
  paths: string[];
  /** En eski raporun yazıldığı an. */
  time: number;
  files: Coverage;
  /** Rapordan sonra değişen dosyalar; satırları kaymış olabileceği için gösterilmez. */
  stale: string[];
}
/** Repoda hazır duran lcov raporları. Test çalıştırılmaz, rapor üretilmez. */
export async function coverage(root: string, graph: Graph): Promise<CoverageReport | null> {
  const dirs = new Set(['', ...[...graph.results.keys()].filter((f) => f.endsWith('/package.json')).map((f) => path.posix.dirname(f))]);
  const out: CoverageReport = { paths: [], time: Infinity, files: {}, stale: [] };
  const stale = new Set<string>();
  for (const dir of dirs)
    for (const name of ['coverage/lcov.info', 'lcov.info']) {
      const rel = path.posix.join(dir, name), full = path.join(root, rel);
      const info = await stat(full).catch(() => null);
      if (!info?.isFile() || info.size > 200 * 1024 * 1024) continue;
      const read = parseLcov(await readFile(full, 'utf8'), (p) => {
        const tries = path.isAbsolute(p) ? [path.relative(root, p)] : [path.join(dir, p), p];
        return tries.map((x) => path.normalize(x).replace(/\\/g, '/')).find((x) => graph.results.has(x)) ?? null;
      });
      out.paths.push(rel);
      out.time = Math.min(out.time, info.mtimeMs);
      for (const [f, rows] of Object.entries(read)) {
        const src = await stat(path.join(root, f)).catch(() => null);
        if (!src || src.mtimeMs > info.mtimeMs) stale.add(f);
        else (out.files[f] ??= []).push(...rows);
      }
    }
  out.stale = [...stale].filter((f) => !out.files[f]);
  return out.paths.length ? out : null;
}
