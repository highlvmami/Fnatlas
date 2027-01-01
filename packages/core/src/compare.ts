import type { CompilerFactory } from './compiler.ts';
import { fits, strict } from './contract.ts';
import { Engine } from './engine.ts';
import { git, isShown } from './files.ts';
import { withTree } from './history.ts';
import { type Impact, type SymbolNode } from './model.ts';
import { assess, oldTexts, type Risk } from './risk.ts';

export interface Branches {
  /** Şu an açık olan branch; commit üstündeyse null. */
  current: string | null;
  /** Son commit'i en yeni olan önce. */
  list: { name: string; time: number; remote: boolean }[];
}
export interface Side extends Omit<Risk, 'base'> {
  name: string;
  hash: string;
  /** Ortak atadan sonraki commit sayısı. */
  commits: number;
}
/** İki branch birleşince sorun çıkarabilecek yer. */
export interface Clash {
  /**
   * same: ikisi de aynı yeri değiştirmiş. gone: bir branch'in sildiği yeri öbürü kullanıyor.
   * call: bir branch'in değiştirdiği tanıma öbüründeki çağrı uymuyor. touch: birinin değiştirdiği yeri, öbürünün değiştirdiği kod kullanıyor.
   */
  kind: 'same' | 'gone' | 'call' | 'touch';
  /** Kullanan yer; "same" için değişen yerin kendisi. */
  id: string;
  line: number;
  /** Öbür branch'te değişen ya da silinen yer. */
  target: string;
  /** id hangi branch'te: 0 ilk, 1 ikinci. */
  side: 0 | 1;
  given?: number;
  params?: NonNullable<SymbolNode['params']>;
  certain: boolean;
}
export interface Comparison {
  /** Ortak ata. */
  base: string;
  sides: [Side, Side];
  clashes: Clash[];
}
export interface CompareOptions {
  createCompiler: CompilerFactory;
  exclude?: string[];
  onStep?: (done: number, total: number) => void;
}

export async function branches(root: string): Promise<Branches> {
  const rows = (await git(root, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)%1f%(committerdate:unix)%1f%(symref)', 'refs/heads', 'refs/remotes'])).split('\n').filter(Boolean);
  const current = await git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']).then((s) => s.trim(), () => null);
  const all = rows.flatMap((r) => {
    const [ref, time, link] = r.split('\x1f');
    return link ? [] : [{ name: ref!.replace(/^refs\/(?:heads|remotes)\//, ''), time: Number(time), remote: ref!.startsWith('refs/remotes/') }];
  });
  return { current, list: all };
}

/** Karşı branch'in görmesi gereken bilgiler; motor kapandıktan sonra da durur. */
interface Seen {
  side: Side;
  /** Bu branch'te değişen koddan çıkan bağlantılar. */
  uses: { id: string; to: string; line: number; certain: boolean; calls: [number, number][] }[];
  now: Map<string, SymbolNode>;
  before: Map<string, SymbolNode>;
}

/**
 * İki branch'in ortak atadan bu yana etkisini ayrı ayrı bulur ve kesiştikleri yerleri gösterir.
 * Dosyalar git nesnelerinden geçici bir klasöre okunur; branch değiştirilmez, repoya hiçbir şey yazılmaz.
 */
export async function compare(root: string, a: string, b: string, opt: CompareOptions): Promise<Comparison> {
  const at = async (name: string): Promise<string> => {
    const hash = await git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${name}^{commit}`]).catch(() => '');
    if (!hash.trim()) throw new Error(`${name} bulunamadı`);
    return hash.trim();
  };
  const [ha, hb] = [await at(a), await at(b)];
  const base = (await git(root, ['merge-base', ha, hb]).catch(() => '')).trim().split('\n')[0]!;
  if (!base) throw new Error(`${a} ile ${b} arasında ortak commit yok`);
  opt.onStep?.(0, 2);
  const one = await look(root, a, ha, base, opt);
  opt.onStep?.(1, 2);
  const two = await look(root, b, hb, base, opt);
  opt.onStep?.(2, 2);
  return { base, sides: [one.side, two.side], clashes: clashes(one, two) };
}

async function look(root: string, name: string, hash: string, base: string, opt: CompareOptions): Promise<Seen> {
  const raw = (await git(root, ['diff', '--name-status', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--relative', base, hash, '--'])).split('\0').filter(Boolean);
  const files: Risk['files'] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) if (isShown(raw[i + 1]!)) files.push({ status: raw[i] === 'A' ? 'added' : raw[i] === 'D' ? 'removed' : 'changed', path: raw[i + 1]! });
  const commits = Number(await git(root, ['rev-list', '--count', `${base}..${hash}`]));
  const texts = await oldTexts(root, base, files);
  return withTree(root, hash, async (dir) => {
    const e = await Engine.open(dir, { createCompiler: opt.createCompiler, exclude: opt.exclude ?? [] });
    try {
      const { old, ...r } = assess(e, files.filter((f) => f.status === 'removed' || e.graph.results.has(f.path)), texts), g = e.graph;
      const mine = r.changed.filter((c) => c.change !== 'removed').map((c) => c.id);
      return {
        side: { name, hash, commits, ...r, files },
        uses: mine.flatMap((id) => g.uses(id).filter((x) => x.kind !== 'import').map((x) => ({ id, to: x.to, line: x.line, certain: x.certain, calls: x.calls ?? [] }))),
        now: new Map(mine.flatMap((id) => (g.symbols.has(id) ? [[id, g.symbols.get(id)!] as const] : []))),
        before: new Map(old.map((s) => [s.id, s])),
      };
    } finally {
      e.close();
    }
  });
}

function clashes(one: Seen, two: Seen): Clash[] {
  const out: Clash[] = [], kinds = (s: Seen): Map<string, Impact['changed'][number]['change']> => new Map(s.side.changed.map((c) => [c.id, c.change]));
  const [ka, kb] = [kinds(one), kinds(two)];
  // İki branch aynı yeri birebir aynı hâle getirdiyse sorun değildir.
  for (const [id, change] of ka) {
    const other = kb.get(id);
    if (!other || (change === 'removed' && other === 'removed')) continue;
    const x = one.now.get(id), y = two.now.get(id);
    if (x && y && x.hash === y.hash) continue;
    if (!id.includes('#') && !(change === 'changed' && other === 'changed')) continue; // dosyanın üst düzey kodu
    out.push({ kind: 'same', id, line: (y ?? x)?.line ?? 1, target: id, side: 1, certain: true });
  }
  for (const [side, from, other, changed] of [[1, two, one, ka], [0, one, two, kb]] as const)
    for (const u of from.uses) {
      const change = changed.get(u.to);
      if (!change || change === 'added') continue;
      const add = (kind: Clash['kind'], line: number, more: Partial<Clash> = {}): void => void out.push({ kind, id: u.id, line, target: u.to, side, certain: u.certain, ...more });
      if (change === 'removed') {
        add('gone', u.line);
        continue;
      }
      const now = other.now.get(u.to)?.params, was = from.now.get(u.to)?.params ?? other.before.get(u.to)?.params;
      const bad = now && was ? u.calls.filter(([, n]) => fits(was, n) && !fits(now, n)) : [];
      for (const [line, given] of bad) add('call', line, { given, params: now!, certain: u.certain && strict(u.to.split('#')[0]!) && strict(u.id.split('#')[0]!) });
      if (!bad.length) add('touch', u.line, { certain: false }); // uyuşabilir de; yalnızca bakılması gereken yer
    }
  const order: Clash['kind'][] = ['gone', 'call', 'same', 'touch'];
  return out.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind) || Number(y.certain) - Number(x.certain) || x.id.localeCompare(y.id));
}
