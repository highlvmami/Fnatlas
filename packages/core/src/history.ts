import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Engine } from './engine.ts';
import { blobs, git, isCode, isShown } from './files.ts';
import { lex } from './lex.ts';
import { nameOf } from './model.ts';

export interface Commit {
  hash: string;
  /** Saniye. */
  time: number;
  author: string;
  subject: string;
}
export interface Point extends Commit {
  /** Kaçıncı commit olduğu, 1'den başlar. */
  nth: number;
  files: number;
  bytes: number;
}
export interface Timeline {
  /** Ana koldaki commit sayısı; noktalar bunların arasından seçilir. */
  total: number;
  points: Point[];
  /** Dosya → her noktadaki [nokta, boyut, değişim]. Yalnızca değiştiği noktalar; boyut 0 ise silinmiş. */
  files: Record<string, [point: number, bytes: number][]>;
}

const FORMAT = '%H%x1f%at%x1f%an%x1f%s';
const commit = (s: string): Commit => {
  const [hash, time, author, subject] = s.split('\x1f');
  return { hash: hash!, time: Number(time), author: author ?? '', subject: subject ?? '' };
};

/** Ana koldan eşit aralıklı commit'ler; ilki ve sonuncusu hep içindedir. */
export async function points(root: string, max: number): Promise<{ total: number; list: (Commit & { nth: number })[] }> {
  const all = (await git(root, ['log', '--first-parent', `--format=${FORMAT}`, 'HEAD', '--', '.'])).split('\n').filter(Boolean).reverse().map(commit);
  const n = Math.min(max, all.length), at = new Set(Array.from({ length: n }, (_, i) => (n === 1 ? all.length - 1 : Math.round((i * (all.length - 1)) / (n - 1)))));
  return { total: all.length, list: [...at].map((i) => ({ ...all[i]!, nth: i + 1 })) };
}
/** O commit'teki dosyalar. Gizli sayılan ve haritada gösterilmeyen dosyalar alınmaz. */
async function tree(root: string, hash: string): Promise<Map<string, { sha: string; bytes: number }>> {
  const out = new Map<string, { sha: string; bytes: number }>();
  for (const row of (await git(root, ['ls-tree', '-r', '-l', '-z', hash])).split('\0')) {
    const m = /^100\d+ blob ([0-9a-f]+) +(\d+)\t(.+)$/s.exec(row);
    if (m && isShown(m[3]!)) out.set(m[3]!, { sha: m[1]!, bytes: Math.max(1, Number(m[2])) });
  }
  return out;
}
export async function timeline(root: string, max = 40): Promise<Timeline> {
  const { total, list } = await points(root, max), files: Timeline['files'] = Object.create(null), out: Point[] = [];
  let before = new Map<string, { sha: string; bytes: number }>();
  const trees: Awaited<ReturnType<typeof tree>>[] = [];
  for (let i = 0; i < list.length; i += 8) trees.push(...(await Promise.all(list.slice(i, i + 8).map((p) => tree(root, p.hash)))));
  for (const [i, p] of list.entries()) {
    const now = trees[i]!;
    for (const [f, x] of now) if (before.get(f)?.sha !== x.sha) (files[f] ??= []).push([i, x.bytes]);
    for (const f of before.keys()) if (!now.has(f)) files[f]!.push([i, 0]);
    out.push({ ...p, files: now.size, bytes: [...now.values()].reduce((n, x) => n + x.bytes, 0) });
    before = now;
  }
  return { total, points: out, files };
}

export interface Pair {
  a: string;
  b: string;
  /** Birlikte değiştikleri commit sayısı ve ayrı ayrı toplamları. */
  n: number;
  na: number;
  nb: number;
}
/** Bir commit çok dosyaya dokunuyorsa (biçimlendirme, taşıma) birliktelik saymaz. */
const WIDE = 25;
/** Hep birlikte değişen dosyalar: en az 3 ortak commit ve ikisinden birinin değişimlerinin en az yarısı. */
export async function together(root: string, alive: (f: string) => boolean, max = 4000): Promise<Pair[]> {
  const now = new Map<string, string>(), count = new Map<string, number>(), pairs = new Map<string, number>();
  const log = await git(root, ['log', '--no-merges', '-M', '--name-status', '-z', '--relative', `--max-count=${max}`, '--no-ext-diff', '--format=%x01', 'HEAD', '--', '.']);
  for (const block of log.split('\x01')) {
    const parts = block.split('\0').map((x) => x.replace(/^\n+/, '')).filter(Boolean), touched: string[] = [];
    for (let i = 0; i < parts.length; ) {
      const kind = parts[i++]!, moved = /^[RC]/.test(kind), old = parts[i++]!, file = moved ? parts[i++]! : old;
      if (file === undefined) break;
      const name = now.get(file) ?? file;
      if (kind.startsWith('R')) now.set(old, name); // daha eski commit'lerde eski adıyla geçer
      if (alive(name)) touched.push(name);
    }
    const set = [...new Set(touched)].sort();
    if (set.length > WIDE) continue;
    for (const f of set) count.set(f, (count.get(f) ?? 0) + 1);
    for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) pairs.set(`${set[i]}\0${set[j]}`, (pairs.get(`${set[i]}\0${set[j]}`) ?? 0) + 1);
  }
  const out: Pair[] = [];
  for (const [k, n] of pairs) {
    const [a, b] = k.split('\0') as [string, string], na = count.get(a)!, nb = count.get(b)!;
    if (n >= 3 && n >= Math.min(na, nb) / 2) out.push({ a, b, n, na, nb });
  }
  const weight = (p: Pair): number => (p.n / (p.na + p.nb - p.n)) * Math.log2(1 + p.n);
  return out.sort((x, y) => weight(y) - weight(x) || (x.a < y.a ? -1 : x.a > y.a ? 1 : x.b < y.b ? -1 : 1));
}

export interface Revision extends Commit {
  /** Bu commit'teki değişiklik; satır başı +, - ya da boşluk. */
  diff: string[];
  /** Önceki yerinden taşınmış görünüyorsa oradaki yeri. */
  movedFrom?: { file: string; name: string; certain: boolean };
}
/** Sözcük kümelerinin ortaklık oranı; ad değişse de gövdesi aynı kalan fonksiyonu tanır. */
function alike(file: string, a: string, b: string): number {
  const bag = (s: string): Map<string, number> => { const m = new Map<string, number>(); for (const t of lex(file, s).text) m.set(t, (m.get(t) ?? 0) + 1); return m; };
  const x = bag(a), y = bag(b);
  let same = 0, all = 0;
  for (const [t, n] of x) same += Math.min(n, y.get(t) ?? 0);
  for (const m of [x, y]) for (const n of m.values()) all += n;
  return all ? (2 * same) / all : 0;
}

/** Fonksiyonun geçmişi, yeniden eskiye. Son kaydedilen (commit'lenen) hâlinden başlar. */
export async function evolution(e: Engine, id: string, max = 200): Promise<Revision[]> {
  const { root } = e, out: Revision[] = [], seen = new Set<string>();
  const show = (hash: string, f: string): Promise<string | null> => (isShown(f) ? git(root, ['show', '--no-ext-diff', '--no-textconv', `${hash}:./${f}`]).catch(() => null) : Promise.resolve(null));
  let file = e.graph.symbols.get(id)?.file ?? '', name = nameOf(id), rev = 'HEAD';
  const now = e.source(file), here = e.graph.symbols.get(id);
  for (let hop = 0; hop < 5 && out.length < max; hop++) {
    const text = await show(rev, file);
    if (text === null) break;
    const syms = e.outlineTexts(new Map([[file, text]])).get(file)?.symbols ?? [];
    const s = syms.find((x) => x.name === name) ?? (hop === 0 && here && now === text ? here : undefined);
    if (!s) break;
    const log = await git(root, ['log', '-M', '--no-ext-diff', '--no-textconv', '--no-color', `--max-count=${max - out.length}`, `--format=%x01${FORMAT}`, `-L${s.line},${s.endLine}:./${file}`, rev]);
    const list = log.split('\x01').filter(Boolean).map((b): Revision & { path: string | null } => {
      const [head, ...rest] = b.split('\n'), from = rest.findIndex((x) => x.startsWith('@@'));
      const path = /^--- (?:a\/)?(.+)$/.exec(rest.find((x) => x.startsWith('--- ')) ?? '')?.[1] ?? null;
      return { ...commit(head!), path: path === '/dev/null' ? null : path, diff: from < 0 ? [] : rest.slice(from).filter((x) => /^[ +@-]/.test(x) || x === '') };
    });
    const fresh = list.filter((x) => !seen.has(x.hash));
    if (!fresh.length) break;
    fresh.forEach((x) => seen.add(x.hash));
    out.push(...fresh.map(({ path: _p, ...x }) => x));
    // En eski kayıt bütünüyle eklemeyse başka bir yerden taşınmış olabilir.
    const last = out.at(-1)!;
    if (last.diff.some((x) => x.startsWith('-') || x.startsWith(' '))) break;
    const body = last.diff.filter((x) => x.startsWith('+')).map((x) => x.slice(1)).join('\n');
    const parent = await git(root, ['rev-parse', '--verify', '-q', `${last.hash}^`]).then((x) => x.trim(), () => '');
    if (!parent) break;
    const changed = (await git(root, ['diff', '--no-ext-diff', '--no-renames', '--name-only', '--relative', '--diff-filter=MD', '-z', parent, last.hash])).split('\0').filter((f) => f && isCode(f) && isShown(f));
    if (!changed.length || changed.length > 60) break;
    const texts = new Map<string, string>(), after = new Map<string, string>();
    const read = (await blobs(root, changed.flatMap((f) => [`${parent}:./${f}`, `${last.hash}:./${f}`]))).map((x) => x?.toString('utf8'));
    changed.forEach((f, i) => {
      if (read[i * 2] !== undefined) texts.set(f, read[i * 2]!);
      if (read[i * 2 + 1] !== undefined) after.set(f, read[i * 2 + 1]!);
    });
    const olds = e.outlineTexts(texts), news = e.outlineTexts(after);
    let best: { file: string; name: string; score: number } | null = null;
    for (const [f, o] of olds) {
      const left = new Set(news.get(f)?.symbols.map((x) => x.name));
      for (const x of o.symbols) {
        if (left.has(x.name) || x.kind !== s.kind) continue; // yerinde duruyor, taşınmamış
        const score = alike(file, body, texts.get(f)!.split('\n').slice(x.line - 1, x.endLine).join('\n')) + (x.name === name ? 0.1 : 0);
        if (score >= 0.6 && (!best || score > best.score)) best = { file: f, name: x.name, score };
      }
    }
    if (!best) break;
    last.movedFrom = { file: best.file, name: best.name, certain: false };
    ({ file, name } = best);
    rev = parent;
  }
  return out;
}

/** Commit'in haritaya giren dosyalarını geçici klasöre yazar; iş bitince klasör silinir. */
export async function withTree<T>(root: string, hash: string, job: (dir: string) => Promise<T>): Promise<T> {
  const tmp = realpathSync.native(os.tmpdir());
  // Yarıda kapatılan bir hesaptan kalan eski klasörler temizlenir.
  for (const f of readdirSync(tmp)) if (/^fnatlas-(?:an|eski)-/.test(f) && Date.now() - (statSync(path.join(tmp, f), { throwIfNoEntry: false })?.mtimeMs ?? Infinity) > 3_600_000) rmSync(path.join(tmp, f), { recursive: true, force: true });
  const dir = mkdtempSync(path.join(tmp, 'fnatlas-an-'));
  try {
    const files = [...(await tree(root, hash))].filter(([, x]) => x.bytes < 2_000_000);
    const texts = await blobs(root, files.map(([, x]) => x.sha));
    files.forEach(([f], i) => {
      const to = path.resolve(dir, f);
      if (!to.startsWith(dir + path.sep)) return;
      mkdirSync(path.dirname(to), { recursive: true });
      if (texts[i]) writeFileSync(to, texts[i]!);
    });
    return await job(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
