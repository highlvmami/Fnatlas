import { h } from './dom.ts';

const list = (s: string): RegExp => new RegExp(`^(?:${s.replace(/ /g, '|')})$`);
/** Yorum, metin, sayı, ad (ardından parantez geliyorsa işlev). */
const tokens = (comment: RegExp, text: RegExp): RegExp => new RegExp(`(${comment.source})|(${text.source})|(\\b\\d[\\w.]*\\b)|([\\p{L}_$][\\p{L}\\p{N}_$]*)(?=(\\s*\\()|)`, 'gu');

const LINE = /"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/, SLASH = /\/\/[^\n]*|\/\*[^]*?(?:\*\/|$)/;
const JS: [RegExp, RegExp] = [
  list('abstract as async await break case catch class const continue debugger declare default delete do else enum export extends finally for from function get if implements import in instanceof interface is keyof let namespace new of private protected public readonly return satisfies set static super switch this throw try type typeof var void while with yield true false null undefined'),
  tokens(new RegExp(`${SLASH.source}|<!--[^]*?(?:-->|$)`), new RegExp(`${LINE.source}|\`(?:\\\\[^]|[^\`\\\\])*\`?`)),
];
const LANGS: Record<string, [RegExp, RegExp]> = {
  py: [
    list('False None True and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return self try while with yield'),
    tokens(/#[^\n]*/, new RegExp(`"""[^]*?(?:"""|$)|'''[^]*?(?:'''|$)|${LINE.source}`)),
  ],
  go: [
    list('any bool break byte case chan const continue default defer else error fallthrough false float64 for func go goto if import int int64 interface iota map nil package range return rune select string struct switch true type var'),
    tokens(SLASH, new RegExp(`${LINE.source}|\`[^\`]*\`?`)),
  ],
  cs: [
    list('abstract as async await base bool break byte case catch char class const continue decimal default delegate do double else enum event explicit extern false file finally fixed float for foreach get global if implicit in init int interface internal is lock long namespace new null object operator out override params partial private protected public readonly record ref required return sealed set short static string struct switch this throw true try typeof uint ulong unsafe using var virtual void when where while with yield'),
    tokens(SLASH, new RegExp(`"""[^]*?(?:"""|$)|\\$?@"(?:""|[^"])*"?|${LINE.source}`)),
  ],
};

/** Satır satır, renklendirilmiş kod. Metin hiçbir zaman HTML olarak yorumlanmaz. */
export function codeLines(source: string, from: number, to: number, plain: boolean, file = ''): HTMLElement[] {
  const all = source.split('\n');
  const first = Math.max(0, from), last = Math.min(all.length, to);
  if (plain) return all.slice(first, last).map((l) => h('code', {}, l || ' '));
  const [words, parts] = LANGS[/[^.]*$/.exec(file)![0]] ?? JS;
  const lines: HTMLElement[] = Array.from({ length: last - first }, () => h('code'));
  let line = 0;
  const put = (text: string, cls: string): void => {
    text.split('\n').forEach((part, i) => {
      if (i) line++;
      const el = lines[line - first];
      if (el && part) el.append(cls ? h('span', { class: cls }, part) : part);
    });
  };
  let at = 0;
  for (const m of source.matchAll(parts)) {
    if (line >= last) break;
    if (m.index > at) put(source.slice(at, m.index), '');
    put(m[0], m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : words.test(m[0]) ? 'k' : m[5] ? 'f' : '');
    at = m.index + m[0].length;
  }
  if (line < last) put(source.slice(at), '');
  return lines;
}
