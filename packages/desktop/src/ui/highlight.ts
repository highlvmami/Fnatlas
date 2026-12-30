import { h } from './dom.ts';

const WORDS = /^(?:abstract|as|async|await|break|case|catch|class|const|continue|debugger|declare|default|delete|do|else|enum|export|extends|finally|for|from|function|get|if|implements|import|in|instanceof|interface|is|keyof|let|namespace|new|of|private|protected|public|readonly|return|satisfies|set|static|super|switch|this|throw|try|type|typeof|var|void|while|with|yield|true|false|null|undefined)$/;
const TOKENS = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|<!--[\s\S]*?(?:-->|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|`(?:\\[\s\S]|[^`\\])*`?)|(\b\d[\w.]*\b)|([A-Za-z_$][\w$]*)(?=(\s*\())?/g;

/** Satır satır, renklendirilmiş kod. Metin hiçbir zaman HTML olarak yorumlanmaz. */
export function codeLines(source: string, from: number, to: number, plain: boolean): HTMLElement[] {
  const all = source.split('\n');
  const first = Math.max(0, from), last = Math.min(all.length, to);
  if (plain) return all.slice(first, last).map((l) => h('code', {}, l || ' '));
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
  for (const m of source.matchAll(TOKENS)) {
    if (line >= last) break;
    if (m.index > at) put(source.slice(at, m.index), '');
    put(m[0], m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : WORDS.test(m[0]) ? 'k' : m[5] ? 'f' : '');
    at = m.index + m[0].length;
  }
  if (line < last) put(source.slice(at), '');
  return lines;
}
