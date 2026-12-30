import { brokenCalls, brokenNames } from './contract.ts';
import type { Engine } from './engine.ts';
import { git, isCode, isShown } from './files.ts';
import { callable, isTest, testedBy } from './health.ts';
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
  const { root, graph } = engine;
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
  const shown = files.filter((f) => isShown(f.path)).sort((a, b) => a.path.localeCompare(b.path));

  const texts = new Map<string, string>();
  const wanted = shown.filter((f) => f.status !== 'added' && isCode(f.path));
  for (let i = 0; i < wanted.length; i += 8)
    await Promise.all(wanted.slice(i, i + 8).map(async (f) => texts.set(f.path, await git(root, ['cat-file', 'blob', `${base}:./${f.path}`]).catch(() => ''))));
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
  return { base, files: shown, changed, items, broken, untested, tests: affectedTests(engine, items, shown), level, why };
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

/** Etkilenen test dosyaları. Üst düzey kodu değişen dosyayı içe aktaran testler de alınır, ama "olası" sayılır. */
export function affectedTests(engine: Engine, items: ImpactItem[], files: { path: string }[]): Risk['tests'] {
  const out = new Map<string, boolean>();
  for (const i of items) {
    const f = fileOf(i.id);
    if (isTest(f) && engine.graph.results.has(f)) out.set(f, (out.get(f) ?? false) || i.certain);
  }
  for (const f of files) if (isTest(f.path) && engine.graph.results.has(f.path)) out.set(f.path, true);
  const bodies = items.filter((i) => i.depth === 0 && !i.id.includes('#')).map((i) => i.id);
  if (bodies.length) for (const f of engine.graph.importers(bodies, true)) if (isTest(f) && !out.has(f)) out.set(f, false);
  return [...out].map(([file, certain]) => ({ file, certain })).sort((a, b) => a.file.localeCompare(b.file));
}
