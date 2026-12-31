import { langOf } from './tree/ir.ts';

/** Kodun sözcükleri. Metin ve sayıların içeriği ayrı durur; yorumlar ayrı listelenir. */
export interface Lexed {
  /** Sözcüğün kendisi; metin için `"`, sayı için `0`. */
  text: string[];
  /** Kaynakta yazdığı hâli; yalnızca metin ve sayılarda. */
  raw: Map<number, string>;
  /** Ad mı (anahtar sözcükler hariç)? */
  name: boolean[];
  /** 1'den başlayan satır. */
  line: number[];
  comments: { line: number; text: string }[];
}

const KEYWORDS = new Set(
  ('abstract as async await base bool boolean break byte case catch chan char class const continue decimal def default defer del delegate do double elif else enum except export extends False false finally float for foreach from func function get go goto if implements import in instanceof int interface internal is lambda let long map namespace new nil None nonlocal not null number object of or and out override package params pass private protected public raise range readonly record ref return sealed select self set static string struct super switch this throw True true try type typeof undefined using var virtual void when where while with yield').split(' '),
);
const TEXT = `"(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'?`;
const REST = `(\\d[\\w.]*)|([\\p{L}_$@][\\p{L}\\p{N}_$]*)|(=>|[=!<>]==?|&&|\\|\\||\\?\\?|\\?\\.|\\.{3}|[+\\-*/%|&^]=|:=|<-|\\+\\+|--|[^\\s])`;
const SLASH = '\\/\\/[^\\n]*|\\/\\*[^]*?(?:\\*\\/|$)';
const RULES: Record<'js' | 'python' | 'go' | 'csharp', RegExp> = {
  js: new RegExp(`(${SLASH}|<!--[^]*?(?:-->|$))|(${TEXT}|\`(?:\\\\[^]|[^\`\\\\])*\`?|(?<=(?:^|[=(,:;!&|?{}\\[\\n]|=>|\\breturn)\\s*)\\/(?![*/\\s])(?:\\\\.|\\[(?:\\\\.|[^\\]\\\\\\n])*\\]|[^/\\\\\\n\\[])+\\/[a-z]*)|${REST}`, 'gu'),
  python: new RegExp(`(#[^\\n]*)|([rRbBfFuU]{0,2}(?:"""[^]*?(?:"""|$)|'''[^]*?(?:'''|$)|${TEXT}))|${REST}`, 'gu'),
  go: new RegExp(`(${SLASH})|(${TEXT}|\`[^\`]*\`?)|${REST}`, 'gu'),
  csharp: new RegExp(`(${SLASH})|([$@]*"""[^]*?(?:"""|$)|\\$?@\\$?"(?:""|[^"])*"?|\\$?(?:${TEXT}))|${REST}`, 'gu'),
};

export function lex(file: string, source: string): Lexed {
  const out: Lexed = { text: [], raw: new Map(), name: [], line: [], comments: [] };
  let line = 1, at = 0;
  for (const m of source.matchAll(RULES[langOf(file) ?? 'js'])) {
    for (let i = source.indexOf('\n', at); i >= 0 && i < m.index; i = source.indexOf('\n', i + 1)) line++;
    at = m.index;
    if (m[1] !== undefined) out.comments.push({ line, text: m[1] });
    else {
      const said = m[2] ?? m[3];
      if (said !== undefined) out.raw.set(out.text.length, said);
      out.text.push(m[2] !== undefined ? '"' : m[3] !== undefined ? '0' : m[0]);
      out.name.push(m[4] !== undefined && !KEYWORDS.has(m[4]));
      out.line.push(line);
    }
  }
  return out;
}

export interface Todo {
  file: string;
  line: number;
  tag: 'TODO' | 'FIXME' | 'HACK' | 'XXX';
  text: string;
}
/** Yorumlardaki TODO, FIXME, HACK ve XXX notları. */
export function todosIn(file: string, l: Lexed): Todo[] {
  return l.comments.flatMap((c) =>
    c.text.split('\n').flatMap((row, i) => {
      const m = /(?<![\w-])(TODO|FIXME|HACK|XXX)(?![\w,-])(?:\([^)]*\))?[:\s-]*(.*)/.exec(row);
      return m ? [{ file, line: c.line + i, tag: m[1] as Todo['tag'], text: m[2]!.replace(/\s*(?:\*\/|-->)\s*$/, '').trim() }] : [];
    }),
  );
}
