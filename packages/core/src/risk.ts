import path from 'node:path';
import { brokenCalls, brokenNames } from './contract.ts';
import type { Engine } from './engine.ts';
import { git, isCode, isShown } from './files.ts';
import { matchPath } from './flow.ts';
import type { Graph } from './graph.ts';
import { affectedTests, callable, isTest, testedBy } from './reach.ts';
import { fileOf, type Broken, type FileResult, type Impact, type ImpactItem, type SymbolNode } from './model.ts';

export interface Risk {
  base: string;
  files: { path: string; status: 'added' | 'changed' | 'removed' }[];
  changed: Impact['changed'];
  items: ImpactItem[];
  broken: Broken[];
  /** Değişen ve hiçbir testten ulaşılamayan fonksiyonlar. */
  untested: string[];
  /** Değişiklikten etkilenen test dosyaları. */
  tests: { file: string; certain: boolean }[];
  level: 'none' | 'low' | 'medium' | 'high';
  why: ('broken' | 'maybe-broken' | 'untested' | 'wide')[];
}

/** Bu kadar yeri etkileyen değişiklik "geniş" sayılır. */
const WIDE = 20;

/** Çalışma klasörünün (ya da yalnızca hazırlanmış dosyaların) base'e göre etkisi. Hiçbir dosyaya yazılmaz. */
export async function risk(engine: Engine, base = 'HEAD', staged = false): Promise<Risk> {
  if (!/^[\w./~^@{}-]+$/.test(base) || base.startsWith('-')) throw new Error('geçersiz karşılaştırma noktası');
  const files: Risk['files'] = [], texts = new Map<string, string>();
  for (const repo of engine.repos ?? ['']) {
    const root = path.join(engine.root, repo), at = (f: string): string => (repo ? `${repo}/${f}` : f);
    const shown = (await changedFiles(root, base, staged)).filter((f) => isShown(f.path)).sort((a, b) => a.path.localeCompare(b.path));
    for (const [f, text] of await oldTexts(root, base, shown)) texts.set(at(f), text);
    files.push(...shown.map((f) => ({ ...f, path: at(f.path) })));
  }
  const { old: _old, ...r } = assess(engine, files, texts);
  return { base, ...r };
}

async function changedFiles(root: string, base: string, staged: boolean): Promise<Risk['files']> {
  const lines = async (args: string[]): Promise<string[]> => (await git(root, args)).split('\0').filter(Boolean);
  await git(root, ['rev-parse', '--git-dir']);
  let hasBase = true;
  try {
    await git(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
  } catch {
    if (base !== 'HEAD') throw new Error(`${base} bulunamadı`);
    hasBase = false; // henüz commit yok
  }
  const files: Risk['files'] = [];
  if (hasBase) {
    const raw = await lines(['diff', '--name-status', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--relative', ...(staged ? ['--cached'] : []), base, '--']);
    for (let i = 0; i + 1 < raw.length; i += 2) files.push({ status: raw[i] === 'A' ? 'added' : raw[i] === 'D' ? 'removed' : 'changed', path: raw[i + 1]! });
  } else for (const f of await lines(['ls-files', '-z', '--cached'])) files.push({ status: 'added', path: f });
  if (!staged) for (const f of await lines(['ls-files', '-z', '--others', '--exclude-standard'])) files.push({ status: 'added', path: f });
  return files;
}

/** Dosyaların base'teki hâli. */
export async function oldTexts(root: string, base: string, files: Risk['files']): Promise<Map<string, string>> {
  const texts = new Map<string, string>(), wanted = files.filter((f) => f.status !== 'added' && isCode(f.path));
  for (let i = 0; i < wanted.length; i += 8)
    await Promise.all(wanted.slice(i, i + 8).map(async (f) => texts.set(f.path, await git(root, ['cat-file', 'blob', `${base}:./${f.path}`]).catch(() => ''))));
  return texts;
}

/** Değişen dosyaların eski metinlerine göre etkisi. */
export function assess(engine: Engine, shown: Risk['files'], texts: Map<string, string>): Omit<Risk, 'base'> & { old: SymbolNode[] } {
  const { graph } = engine;
  const before = engine.outlineTexts(texts);

  const changed: Risk['changed'] = [], removed: SymbolNode[] = [], kept: SymbolNode[] = [];
  for (const f of shown) {
    if (!isCode(f.path)) continue;
    const a = before.get(f.path), b = f.status === 'removed' ? undefined : graph.results.get(f.path);
    diffFiles(f.path, a, b, changed, removed);
    kept.push(...(a?.symbols ?? []));
  }
  const items = graph.impact(changed.filter((c) => c.change !== 'removed' && graph.has(c.id)).map((c) => c.id));
  const broken = [...brokenCalls(graph, kept), ...brokenNames(graph, removed, (f) => engine.source(f))];
  broken.push(...lostRoutes(graph, texts, (f) => engine.source(f)));
  const have = new Set(items.map((i) => i.id));
  // Silinen tanımı hâlâ kullananlar ve onların kullanıcıları
  for (const b of broken) if (b.reason === 'removed' && !have.has(b.id)) (have.add(b.id), items.push({ id: b.id, depth: 1, certain: b.certain, via: b.target }));

  const tested = testedBy(graph);
  const untested = changed.filter((c) => c.change !== 'removed' && callable(graph.symbols.get(c.id)) && !isTest(fileOf(c.id)) && !tested.has(c.id)).map((c) => c.id);
  const reached = items.filter((i) => i.depth > 0).length;
  const why: Risk['why'] = [];
  if (broken.some((b) => b.certain)) why.push('broken');
  else if (broken.length) why.push('maybe-broken');
  if (untested.length) why.push('untested');
  if (reached >= WIDE) why.push('wide');
  const level = !changed.length ? 'none' : why.includes('broken') || (why.includes('untested') && why.includes('wide')) ? 'high' : why.length ? 'medium' : 'low';
  return { files: shown, changed, items, broken, untested, tests: affectedTests(graph, items, shown), level, why, old: kept };
}

/** Rota tanımları: `.get('/x'` ve `.route('/x').get(` */
function routeTexts(text: string): Map<string, { method: string; path: string }> {
  const out = new Map<string, { method: string; path: string }>();
  const add = (method: string, path: string): void => void (path !== '/' && out.set(`${method.toUpperCase()} ${path}`, { method: method.toUpperCase(), path }));
  for (const m of text.matchAll(/\.(get|post|put|patch|delete|all)\(\s*(['"`])(\/[^'"`\n]*)\2/g)) add(m[1]!, m[3]!);
  for (const m of text.matchAll(/\.route\(\s*(['"`])(\/[^'"`\n]*)\1\s*\)([^;]*)/g)) for (const x of m[3]!.matchAll(/\.(get|post|put|patch|delete|all)\(/g)) add(x[1]!, m[2]!);
  return out;
}
/** Eski dosyada olup yenisinde olmayan rotalara giden, artık karşılıksız istekler. Eski ön ek bilinmediği için "olası". */
function lostRoutes(graph: Graph, texts: Map<string, string>, now: (f: string) => string | null): Broken[] {
  const gone = [...texts].flatMap(([id, old]) => {
    const have = routeTexts(now(id) ?? '');
    return [...routeTexts(old)].filter(([k]) => !have.has(k)).map(([, r]) => ({ ...r, id, parts: r.path.split('/').length - 1 }));
  });
  if (!gone.length) return [];
  return graph.flow().report().requests.flatMap((q) => {
    if (q.external || !q.url || q.routes.length) return [];
    const parts = q.url.split('?')[0]!.split('/');
    const r = gone.find((g) => (g.method === 'ALL' || !q.method || g.method === q.method) && matchPath(g.path, '/' + parts.slice(-g.parts).join('/')) > 0);
    return r ? [{ id: q.id, line: q.line, target: r.id, reason: 'route' as const, what: `${q.method ?? '?'} ${q.url}`, certain: false }] : [];
  });
}

export function diffFiles(file: string, a: Pick<FileResult, 'symbols' | 'bodyHash'> | undefined, b: FileResult | undefined, out: Impact['changed'], gone?: SymbolNode[]): void {
  const old = new Map(a?.symbols.map((s) => [s.id, s]));
  for (const s of b?.symbols ?? []) {
    const o = old.get(s.id);
    if (!o) out.push({ id: s.id, change: 'added' });
    else if (o.hash !== s.hash) out.push({ id: s.id, change: 'changed' });
    old.delete(s.id);
  }
  for (const s of old.values()) (out.push({ id: s.id, change: 'removed' }), gone?.push(s));
  if (!a) out.push({ id: file, change: 'added' });
  else if (!b) out.push({ id: file, change: 'removed' });
  else if (a.bodyHash !== b.bodyHash) out.push({ id: file, change: 'changed' });
}
