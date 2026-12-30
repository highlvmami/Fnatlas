import type { Graph } from './graph.ts';
import { fileOf, nameOf, type Broken, type SymbolNode } from './model.ts';
import { shortName } from './names.ts';

type Params = NonNullable<SymbolNode['params']>;
const fits = (p: Params, n: number): boolean => n >= p.min && (p.max === null || n <= p.max);
const isTs = (f: string): boolean => /\.[cm]?tsx?$/i.test(f);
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
          out.push({ id: e.from, line, target: o.id, reason: given < now.params.min ? 'few' : 'many', given, params: now.params, certain: e.certain && isTs(fileOf(e.from)) && isTs(o.file) });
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
