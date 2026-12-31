import type { Graph } from './graph.ts';
import { fileOf } from './model.ts';

export const RULES_FILE = 'fnatlas.rules.json';

export interface Rule {
  name: string;
  from: string[];
  to: string[];
  except: string[];
  /** Yalnızca tür kullanan bağlantılar da sayılsın mı? */
  types: boolean;
}
export interface Violation {
  rule: string;
  from: string;
  /** Sembol, dosya ya da `paket:ad`. */
  to: string;
  line: number;
  at: string;
  certain: boolean;
}
export interface RuleReport {
  /** Kural dosyası var mı? */
  exists: boolean;
  /** Dosya okunamadıysa ya da bir kural eksikse nedeni. */
  error: string | null;
  rules: { name: string; count: number }[];
  violations: Violation[];
}

/** `src/ui/**` gibi kalıp. `*` klasör sınırını geçmez, `**` geçer. */
export function glob(p: string): RegExp {
  const body = p.replace(/^\.?\//, '').replace(/\/$/, '/**').split(/(\*\*\/|\*\*|\*|\?|\{[^}]*\})/).map((x) =>
    x === '**/' ? '(?:.*/)?' : x === '**' ? '.*' : x === '*' ? '[^/]*' : x === '?' ? '[^/]' : /^\{.*\}$/.test(x) ? `(?:${x.slice(1, -1).split(',').map(quote).join('|')})` : quote(x),
  );
  return new RegExp(`^${body.join('')}$`);
}
const quote = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function readRules(text: string): { rules: Rule[]; error: string | null } {
  let json: any;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { rules: [], error: (e as Error).message };
  }
  const list = (v: unknown): string[] | null => (typeof v === 'string' ? [v] : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : null);
  if (!Array.isArray(json?.rules)) return { rules: [], error: '"rules"' };
  const rules: Rule[] = [];
  for (const [i, r] of json.rules.entries()) {
    const from = list(r?.from), to = list(r?.to), except = r?.except === undefined ? [] : list(r.except);
    if (!from?.length || !to?.length || !except) return { rules: [], error: `"rules"[${i}]: "from", "to"` };
    rules.push({ name: typeof r.name === 'string' && r.name ? r.name : `${from.join(', ')} ✕ ${to.join(', ')}`, from, to, except, types: r.types === true });
  }
  return { rules, error: null };
}

/** Kurala uymayan doğrudan bağlantılar. packages: dosyanın içe aktardığı dış paketler. */
export function violations(graph: Graph, text: string | null, packages: Map<string, [name: string, line: number][]> = new Map()): RuleReport {
  if (text === null) return { exists: false, error: null, rules: [], violations: [] };
  const { rules, error } = readRules(text), out: Violation[] = [], files = [...graph.results.keys()].sort();
  for (const r of rules) {
    const test = (list: string[]): ((f: string) => boolean) => { const all = list.map(glob); return (f) => all.some((x) => x.test(f)); };
    const from = test(r.from), except = test(r.except);
    const to = test(r.to.filter((x) => !x.startsWith('paket:') && !x.startsWith('package:'))), outside = test(r.to.flatMap((x) => /^(?:paket|package):(.+)$/.exec(x)?.[1] ?? []));
    for (const f of files) {
      if (!from(f) || except(f)) continue;
      const seen = new Map<string, Violation>();
      for (const id of [f, ...graph.results.get(f)!.symbols.map((s) => s.id)])
        for (const e of graph.uses(id)) {
          const target = fileOf(e.to);
          if (target === f || e.kind === 'dispatch' || !to(target) || from(target) || except(target)) continue;
          if (!r.types && (e.typeOnly || e.kind === 'type')) continue;
          seen.set(`${e.from} ${e.to}`, { rule: r.name, from: e.from, to: e.to, line: e.line, at: e.at ?? f, certain: e.certain });
        }
      // İçe aktarma satırı, aynı dosyaya giden asıl kullanım varsa yinelenmez.
      for (const [k, v] of seen) if (v.from === f && !v.to.includes('#') && [...seen.values()].some((o) => o !== v && o.certain && fileOf(o.to) === v.to)) seen.delete(k);
      for (const [name, line] of packages.get(f) ?? []) if (outside(name)) seen.set(`${f} paket:${name}`, { rule: r.name, from: f, to: `paket:${name}`, line, at: f, certain: true });
      out.push(...seen.values());
    }
  }
  return { exists: true, error, rules: rules.map((r) => ({ name: r.name, count: out.filter((v) => v.rule === r.name).length })), violations: out };
}
