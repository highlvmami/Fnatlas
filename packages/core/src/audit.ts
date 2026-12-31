import { copies, type Copy } from './copies.ts';
import { Engine, type EngineOptions } from './engine.ts';
import { points, withTree, type Commit } from './history.ts';
import { lex, todosIn, type Lexed, type Todo } from './lex.ts';
import { isCode } from './names.ts';
import { imports, packages, type PackReport } from './packages.ts';
import { isTest } from './reach.ts';
import { RULES_FILE, violations, type RuleReport } from './rules.ts';
import { score, SCORE_VERSION, type Score } from './score.ts';
import type { Store } from './store.ts';

export interface Audit {
  copies: Copy[];
  todos: Todo[];
  rules: RuleReport;
  packs: PackReport;
  score: Score | null;
}
/** Kodun tamamına bakan sağlık soruları; hepsi aynı okumadan çıkar. */
export function audit(e: Engine): Audit {
  const code = new Map<string, Lexed>(), todos: Todo[] = [], texts = new Map<string, string | null>();
  const source = (f: string): string | null => { if (!texts.has(f)) texts.set(f, e.source(f)); return texts.get(f)!; };
  for (const r of e.graph.results.values()) {
    const f = r.file.path, text = isCode(f) && r.file.analyzed ? source(f) : null;
    if (text === null) continue;
    const l = lex(f, text);
    todos.push(...todosIn(f, l));
    if (!isTest(f)) code.set(f, l);
  }
  todos.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  const used = imports(e.graph, source), same = copies(code);
  return { copies: same, todos, rules: violations(e.graph, e.source(RULES_FILE), used), packs: packages(e.root, e.graph, source, used), score: score(e.graph, same) };
}
/** Yalnızca mimari kurallar; her kayıttan sonra bakılacak kadar hızlıdır. */
export function rules(e: Engine): RuleReport {
  const text = e.source(RULES_FILE);
  return violations(e.graph, text, text && /"(?:paket|package):/.test(text) ? imports(e.graph, (f) => e.source(f)) : undefined);
}

export interface Scored extends Commit {
  nth: number;
  score: Score | null;
}
/** Bir commit'in puanı. Her zaman temiz bir kopyadan hesaplanır; kurulu paketler ve kaydedilmemiş değişiklikler karışmaz. */
export function scoreAt(root: string, hash: string, opt: Pick<EngineOptions, 'createCompiler' | 'exclude'>): Promise<Score | null> {
  return withTree(root, hash, async (dir) => {
    const e = await Engine.open(dir, opt);
    try {
      const code = new Map([...e.graph.results.values()].flatMap((r) => { const f = r.file.path, s = isCode(f) && r.file.analyzed && !isTest(f) ? e.source(f) : null; return s === null ? [] : [[f, lex(f, s)] as const]; }));
      return score(e.graph, copies(code));
    } finally {
      e.close();
    }
  });
}
const KEY = 'scores';
interface Kept { version: number; exclude: string; scores: Record<string, Score | null> }
export function keptScores(store: Store | undefined, exclude: string[]): Record<string, Score | null> {
  try {
    const k = JSON.parse(store?.meta(KEY) ?? 'null') as Kept | null;
    return k?.version === SCORE_VERSION && k.exclude === exclude.join('\n') ? k.scores : {};
  } catch {
    return {};
  }
}
export function keepScores(store: Store, exclude: string[], scores: Record<string, Score | null>): void {
  store.setMeta(KEY, JSON.stringify({ version: SCORE_VERSION, exclude: exclude.join('\n'), scores } satisfies Kept));
}
/** Seçilmiş commit'lerin puanları, eskiden yeniye. have: önceden hesaplananlar. */
export async function* scoreHistory(root: string, max: number, opt: Pick<EngineOptions, 'createCompiler' | 'exclude'>, have: Record<string, Score | null> = {}): AsyncGenerator<Scored & { done: number; total: number }> {
  const { list } = await points(root, max);
  let done = 0;
  for (const p of list) yield { ...p, score: p.hash in have ? have[p.hash]! : await scoreAt(root, p.hash, opt), done: ++done, total: list.length };
}
