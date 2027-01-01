import type { Graph } from './graph.ts';
import { fileOf, nameOf, type Broken, type SymbolNode } from './model.ts';
import { shortName } from './names.ts';
import { langOf } from './tree/ir.ts';

type Params = NonNullable<SymbolNode['params']>;
export const fits = (p: Params, n: number): boolean => n >= p.min && (p.max === null || n <= p.max);
// Vue ve Svelte bileşenleri TypeScript kullanmayabilir; orada da olası denir.
export const strict = (f: string): boolean => /\.(?:[cm]?tsx?|go|cs|py)$/i.test(f);
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Eski hâline uyan ama yeni hâline uymayan çağrılar.
 * JavaScript'te eksik değer vermek yasak olmadığı için orada sonuç "olası"dır.
 */
export function brokenCalls(graph: Graph, old: Iterable<SymbolNode>): Broken[] {
  const out: Broken[] = [];
  for (const o of old) {
    const now = graph.symbols.get(o.id);
    if (!o.params || !now?.params || (o.params.min === now.params.min && o.params.max === now.params.max)) continue;
    for (const e of graph.usedBy(o.id))
      for (const [line, given] of e.calls ?? [])
        if (fits(o.params, given) && !fits(now.params, given))
          out.push({ id: e.from, line, target: o.id, reason: given < now.params.min ? 'few' : 'many', given, params: now.params, certain: e.certain && strict(fileOf(e.from)) && strict(o.file) });
  }
  return out;
}

/** Silinen tanımın adını hâlâ kullanan yerler. Aynı ad artık başka bir yere bağlanıyorsa sayılmaz. */
export function brokenNames(graph: Graph, removed: Iterable<SymbolNode>, source: (f: string) => string | null): Broken[] {
  const out: Broken[] = [];
  for (const s of removed) {
    const name = shortName(nameOf(s.id).replace(/~\d+$/, ''));
    if (s.kind === 'callback' || s.parent || !/^[\w$]+$/.test(name) || name === 'default') continue;
    const word = new RegExp(`(?<![\\w$.])${escape(name)}(?![\\w$])`), any = new RegExp(`(?<![\\w$])${escape(name)}(?![\\w$])`);
    if (langOf(s.file)) {
      out.push(...treeNames(graph, s, name, source));
      continue;
    }
    const users = [...new Set([...graph.importers([s.file], false), ...(graph.results.has(s.file) ? [s.file] : [])])];
    for (const f of users) {
      const r = graph.results.get(f), text = source(f);
      if (!r || !text || !any.test(text) || r.symbols.some((x) => shortName(x.name) === name) || r.edges.some((e) => shortName(nameOf(e.to)) === name)) continue;
      // Tanım başka dosyaya taşınmış ve bu dosya onu yeni yerinden alıp yeniden dışa veriyor olabilir.
      if (r.edges.some((e) => e.kind === 'import' && e.to !== s.file && graph.results.get(e.to)?.symbols.some((x) => x.exported && x.name === name))) continue;
      const imported = new RegExp(`\\{[^}]*(?<![\\w$])${escape(name)}(?![\\w$])[^}]*\\}\\s*(?:from\\b|=\\s*(?:await\\s+)?(?:import|require)\\b)`).test(text);
      let block = false, inImport = false;
      text.split('\n').forEach((raw, i) => {
        const l = raw.trim();
        if (block || l.startsWith('/*')) return void (block = !l.includes('*/'));
        if (/^import\b/.test(l)) inImport = true;
        const skip = inImport || l.startsWith('//') || l.startsWith('*');
        if (inImport && /['"]\s*;?\s*(?:with\b.*)?$/.test(l)) inImport = false;
        const code = l.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, '');
        if (skip || !(imported || f === s.file ? word : any).test(code)) return;
        if (!imported && f !== s.file && !new RegExp(`\\.${escape(name)}(?![\\w$])`).test(code)) return;
        const line = i + 1;
        const at = r.symbols.filter((x) => x.line <= line && x.endLine >= line).sort((a, b) => a.endLine - a.line - (b.endLine - b.line))[0];
        out.push({ id: at?.id ?? f, line, target: s.id, reason: 'removed', certain: imported });
      });
    }
  }
  return out;
}

/** Python, Go ve C# için: adı içe aktaran, aynı pakette duran ya da adı geçiren dosyalar. */
function treeNames(graph: Graph, s: SymbolNode, name: string, source: (f: string) => string | null): Broken[] {
  const lang = langOf(s.file)!, n = escape(name), dir = s.file.slice(0, s.file.lastIndexOf('/') + 1), out: Broken[] = [];
  const files = lang === 'python' ? new Set([s.file, ...graph.importers([s.file], false)]) : [...graph.results.keys()].filter((f) => langOf(f) === lang);
  for (const f of files) {
    const r = graph.results.get(f), text = source(f);
    if (!r || !text?.includes(name) || r.symbols.some((x) => shortName(x.name) === name) || r.edges.some((e) => shortName(nameOf(e.to)) === name)) continue;
    const near = lang === 'go' && f.slice(0, f.lastIndexOf('/') + 1) === dir;
    const bare = new RegExp(`(?<![\\w.])${n}(?!\\w)`), dotted = new RegExp(`(?<![\\w.])\\w+\\.${n}(?!\\w)`);
    let sure = false, use = bare;
    if (lang === 'python') {
      if (f !== s.file) {
        sure = new RegExp(`^[ \\t]*from\\s+[\\w.]+\\s+import\\s+(?:\\([^)]*|[^\\n(]*)(?<!\\w)${n}(?!\\w)`, 'm').test(text);
        if (!sure) use = dotted;
      }
    } else if (lang === 'go') {
      const pkg = /([^/]+)\/$/.exec(dir)?.[1];
      if (!near && (!pkg || !new RegExp(`"[^"\\n]*(?:^|/|")?${escape(pkg)}"`).test(text))) continue;
      sure = !new RegExp(`(?<![\\w.])${n}\\s*(?::=|,[^\\n]*:=)|\\b(?:var|const)\\s+${n}\\b`).test(text);
      if (!near) use = new RegExp(`(?<![\\w.])${escape(pkg!)}\\.${n}(?!\\w)`);
    } else use = new RegExp(`(?:\\bnew\\s+|\\btypeof\\(|[<(,:]\\s*|^\\s*|\\b(?:public|private|internal|protected|static|readonly|is|as)\\s+)${n}(?:[?.<>,()\\[{;]|\\s+\\w|\\s*$)`);
    let quote = '';
    text.split('\n').forEach((raw, i) => {
      // Üç tırnaklı metinler ve blok yorumlar atlanır.
      let l = raw;
      if (quote) {
        const e = l.indexOf(quote);
        if (e < 0) return;
        l = l.slice(e + quote.length);
        quote = '';
      }
      l = lang === 'python' ? l.replace(/(\"\"\"|''').*?\1/g, '""') : l.replace(/\/\*.*?\*\//g, ' ');
      l = l.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(lang === 'python' ? /#.*$/ : /\/\/.*$/, '');
      const open = (lang === 'python' ? /\"\"\"|'''/ : lang === 'go' ? /`|\/\*/ : /\/\*/).exec(l);
      if (open) (quote = open[0] === '/*' ? '*/' : open[0]), (l = l.slice(0, open.index));
      if (/^\s*(?:from|import|using|package)\b/.test(l) || !use.test(l)) return;
      const line = i + 1, at = r.symbols.filter((x) => x.line <= line && x.endLine >= line).sort((a, b) => a.endLine - a.line - (b.endLine - b.line))[0];
      out.push({ id: at?.id ?? f, line, target: s.id, reason: 'removed', certain: sure });
    });
  }
  return out;
}
