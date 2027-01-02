import { fileOf, nameOf, type Graph, type Risk } from '@fnatlas/core';
import { TEXT, type Lang } from './text.ts';

/** Yorumun Fnatlas'a ait olduğunu gösterir; aynı PR'da yenisi yazılmaz, bu yorum güncellenir. */
export const MARK = '<!-- fnatlas-pr -->';
/** Adlar PR'daki koddan gelir; kod biçimi dışına çıkıp bağlantı ya da bahsetme olamaz. */
const code = (s: string): string => '`' + s.replace(/[`\r\n|<>]/g, ' ').slice(0, 160).trim() + '`';

/** PR yorumu olarak yazılacak etki özeti. */
export function summary(r: Risk, graph: Graph, lang: Lang, max = 15): string {
  const T = TEXT[lang], P = T.pr, out = [MARK, `## ${P.title}`, ''];
  if (r.level === 'none') return [...out, P.none, ''].join('\n');
  const at = (id: string): string => { const s = graph.symbols.get(id); return s ? `${s.file}:${s.line}` : fileOf(id); };
  const label = (id: string): string => (id.includes('#') ? `${code(nameOf(id))} ${code(at(id))}` : code(id));
  const maybe = (certain: boolean): string => (certain ? '' : ` _(${T.maybe})_`);
  const reached = r.items.filter((i) => i.depth > 0), certain = reached.filter((i) => i.certain).length, changed = r.changed.filter((c) => c.id.includes('#'));
  const list = (title: string, rows: string[], open = false): void => {
    if (!rows.length) return;
    const body = [...rows.slice(0, max).map((x) => `- ${x}`), ...(rows.length > max ? [`- ${P.more(rows.length - max)}`] : [])];
    out.push(...(open ? [`**${title} (${rows.length})**`, '', ...body] : [`<details><summary>${title} (${rows.length})</summary>`, '', ...body, '', '</details>']), '');
  };
  out.push(`**${P.level[r.level]}** ${r.why.map((w) => P.why[w]).join(' ')}`.trim(), '', P.counts(r.files.length, changed.length, reached.length, certain, reached.length - certain), '');
  list(P.broken, r.broken.map((b) => `${label(b.id)}${b.line ? ` (${P.line} ${b.line})` : ''}: ${code(b.target.includes('#') ? nameOf(b.target) : b.target)}${maybe(b.certain)}`), true);
  list(P.untested, r.untested.map(label), true);
  list(P.changed, changed.map((c) => `${label(c.id)} ${P.change[c.change]}`));
  list(P.affected, reached.map((i) => label(i.id) + maybe(i.certain)));
  list(P.tests, r.tests.map((x) => code(x.file) + maybe(x.certain)));
  out.push(`<sub>${P.foot}</sub>`, '');
  return out.join('\n').slice(0, 60_000);
}
