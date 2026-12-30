/** Svelte ve Vue dosyalarını TypeScript'e çevirir. Uzunluk ve satırlar aynı kalır; bulunan her yer asıl dosyadaki yeridir. */
export const isSfc = (f: string): boolean => /\.(?:svelte|vue)$/i.test(f);

/** Çerçevelerin içe aktarılmadan kullanılan adları; yoksa her kullanım "hedefi bulunamadı" sayılırdı. */
export const SFC_GLOBALS = `
declare function $state<T>(v: T): T; declare function $state<T>(): T | undefined;
declare namespace $state { function raw<T>(v?: T): T; function snapshot<T>(v: T): T; function eager<T>(v: T): T; }
declare function $derived<T>(v: T): T; declare namespace $derived { function by<T>(f: () => T): T; }
declare function $effect(f: () => void | (() => void)): void;
declare namespace $effect { function pre(f: () => void | (() => void)): void; function root(f: () => void): () => void; function tracking(): boolean; function pending(): number; }
declare function $props(): any; declare namespace $props { function id(): string; }
declare function $bindable<T>(v?: T): T; declare function $inspect(...v: unknown[]): { with(f: (...v: any[]) => void): void }; declare function $host(): HTMLElement;
declare function defineProps<T = any>(v?: unknown): T; declare function withDefaults<T>(p: T, d: unknown): T;
declare function defineEmits<T = (e: string, ...v: any[]) => void>(v?: unknown): T; declare function defineExpose(v?: unknown): void;
declare function defineModel<T = any>(...v: unknown[]): { value: T }; declare function defineSlots<T = any>(): T; declare function defineOptions(v: unknown): void;
declare const ${Array.from({ length: 30 }, (_, i) => '_'.repeat(i + 1) + ': any').join(', ')};
declare const $event: any, $emit: any, $slots: any, $attrs: any, $refs: any, $el: any, $router: any, $route: any, $t: any, $store: any, $nextTick: any;
`;
const RUNES = /^\$(?:state|derived|effect|props|bindable|inspect|host|\$\w*)$/;
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;

/** Açılan ayracın kapandığı yer; metin, yorum ve kalıp metinlerinin içindekiler sayılmaz. */
function closing(s: string, at: number, end: number): number {
  const open: string[] = [];
  for (let i = at; i < end; i++) {
    const c = s[i]!;
    if (c === '"' || c === "'") {
      for (i++; i < end && s[i] !== c && s[i] !== '\n'; i++) if (s[i] === '\\') i++;
    } else if (c === '`') {
      for (i++; i < end && s[i] !== '`'; i++) {
        if (s[i] === '\\') i++;
        else if (s[i] === '$' && s[i + 1] === '{') i = closing(s, i + 1, end);
      }
    } else if (c === '/' && s[i + 1] === '*') i = Math.max(i, s.indexOf('*/', i + 2) + 1);
    else if (c === '/' && s[i + 1] === '/') { const n = s.indexOf('\n', i); i = n < 0 ? end : n; }
    else if (c === '{' || c === '(' || c === '[') open.push(c);
    else if (c === '}' || c === ')' || c === ']') {
      open.pop();
      if (!open.length) return i;
    }
  }
  return end;
}
/** En dıştaki ayracın yeri: `a as b` içindeki " as " gibi. */
function split(s: string, from: number, to: number, what: RegExp): RegExpExecArray | null {
  let last: RegExpExecArray | null = null;
  for (let i = from; i < to; i++) {
    if ('({['.includes(s[i]!)) { i = closing(s, i, to); continue; }
    if ('"\'`'.includes(s[i]!)) { const q = s[i]!; for (i++; i < to && s[i] !== q; i++) if (s[i] === '\\') i++; continue; }
    what.lastIndex = i;
    const m = what.exec(s);
    if (m && m.index === i && i + m[0].length <= to) return (m as RegExpExecArray);
  }
  return last;
}
/** Bir kalıbın (`{ id, ad: x = 1 }`, `m, i`) tanıttığı adlar. */
function names(pattern: string): string[] {
  return [...pattern.replace(/=[^,}\])]*/g, '').matchAll(/([A-Za-z_$][\w$]*)(?!\s*:)(?![\w$])/g)].map((m) => m[1]!);
}

export interface Sfc {
  /** Aynı uzunlukta TypeScript metni (sonuna yalnızca `;export{}` eklenir). */
  code: string;
  /** Kod olmayan kısım: şablon ve stil. Değişip değişmediğini anlamak için. */
  markup: string;
}

export function convert(file: string, text: string): Sfc {
  const vue = /\.vue$/i.test(file);
  const out = text.replace(/[^\r\n]/g, ' ').split('');
  const put = (i: number, c: string): void => { if (i >= 0 && i < out.length && text[i] !== '\n' && text[i] !== '\r') out[i] = c; };
  // Betik, stil ve yorumlar şablondan ayrılır.
  const blocks: { from: number; to: number }[] = [];
  let plain = true;
  for (const m of text.matchAll(/<!--[^]*?(?:-->|$)|<(script|style)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([^]*?)(?:<\/\1\s*>|$)/gi)) {
    const inTemplate = m[1] && vue && depthOfTemplate(text, m.index) > 0;
    blocks.push({ from: m.index, to: m.index + m[0].length });
    if (m[1]?.toLowerCase() !== 'script' || inTemplate) continue;
    if (/\/$/.test(m[2]!)) continue;
    const start = m.index + m[0].indexOf('>', 7 + m[2]!.length) + 1;
    plain = false;
    for (let i = start; i < start + m[3]!.length; i++) out[i] = text[i]!;
    if (!vue) stores(text.slice(start, start + m[3]!.length), start);
    put(start + m[3]!.length, ';');
  }
  void plain;
  const free = (i: number): number => blocks.find((b) => i >= b.from && i < b.to)?.to ?? -1;

  /** Şablondaki `$sayac`, `sayac` deposunun değeridir. */
  function stores(code: string, at: number): void {
    for (const m of code.matchAll(/(?<![\w$.'"`])\$[A-Za-z_][\w$]*/g)) if (!RUNES.test(m[0])) out[at + m.index] = ' ';
  }
  const scopes: Set<string>[] = [new Set()];
  const hidden = (n: string): boolean => scopes.some((s) => s.has(n));
  const copy = (a: number, b: number): void => {
    for (let i = a; i < b; i++) out[i] = text[i]!;
    for (const m of text.slice(a, b).matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)) if (hidden(m[0])) for (let i = 0; i < m[0].length; i++) out[a + m.index + i] = '_';
    if (!vue) stores(text.slice(a, b), a);
  };
  /** İfadeyi kendi başına bir deyim olarak yazar. Önündeki ve ardındaki karakter boş olmalı. */
  const emit = (a: number, b: number, paren = false): void => {
    if (!text.slice(a, b).trim()) return;
    copy(a, b);
    if (paren) (put(a - 2, ';'), put(a - 1, '('), put(b, ')'));
    else (put(a - 1, ';'), put(b, ';'));
  };

  if (!vue) {
    for (let i = 0; i < text.length; i++) {
      const skip = free(i);
      if (skip >= 0) { i = skip - 1; continue; }
      if (text[i] === '<') {
        const m = /^<([A-Z][\w$]*|[a-z][\w$]*(?=\.))/.exec(text.slice(i, i + 80));
        if (m) emit(i + 1, i + 1 + m[1]!.length);
        continue;
      }
      // use:ad, transition:ad, bind:ad (değersiz), class:ad (değersiz)
      const d = /^\s(use|transition|in|out|animate|bind|class|style):([A-Za-z_$][\w$]*)(?=[\s/>|=.])/.exec(text.slice(i, i + 90));
      if (d) {
        const from = i + d[0].length - d[2]!.length, to = i + d[0].length;
        if (/^(?:use|transition|in|out|animate)$/.test(d[1]!) || text[to] !== '=') emit(from, to);
        i = to - 1;
        continue;
      }
      if (text[i] !== '{') continue;
      const end = closing(text, i, text.length), a = i + 1;
      const tag = /^\s*(#if|:else\s+if|#key|#each|#await|#snippet|:then|:catch|:else|@html|@render|@const|@attach|@debug|\/\w+|\.\.\.)/.exec(text.slice(a, end));
      const from = a + (tag?.[0].length ?? 0);
      switch (tag?.[1]!.replace(/\s+/g, ' ')) {
        case undefined:
          // on:click={() => …} ve style={{…}} öznitelik, gerisi metin
          emit(a, end, /^\s*\{/.test(text.slice(a, end)) && text[i - 1] === '=');
          if (/^\s*\{/.test(text.slice(a, end)) && text[i - 1] === '=') put(i, '(');
          break;
        case '#each': {
          const as = split(text, from, end, /\sas\s/y);
          emit(from, as ? as.index : end);
          const rest = as ? text.slice(as.index + as[0].length, end) : '';
          const key = as ? split(text, as.index + as[0].length, end, /\(/y) : null;
          void key;
          scopes.push(new Set(names(rest.replace(/\([^]*\)\s*$/, ''))));
          break;
        }
        case '#await': {
          const then = split(text, from, end, /\sthen\s/y);
          emit(from, then ? then.index : end);
          scopes.push(new Set(then ? names(text.slice(then.index + 6, end)) : []));
          break;
        }
        case ':then': case ':catch': scopes[scopes.length - 1] = new Set(names(text.slice(from, end))); break;
        case '#snippet': {
          const p = text.indexOf('(', from), name = text.slice(from, p < 0 || p > end ? end : p).trim();
          scopes[0]!.add(name);
          scopes.push(new Set(p > 0 && p < end ? names(text.slice(p + 1, end).replace(/:\s*[^,)]+/g, '')) : []));
          break;
        }
        case '#if': case '#key': scopes.push(new Set()); emit(from, end); break;
        case '@const': {
          const eq = split(text, from, end, /=(?!=)/y);
          if (eq) { emit(eq.index + 1, end); for (const n of names(text.slice(from, eq.index).replace(/:[^,}]*$/, ''))) scopes.at(-1)!.add(n); }
          break;
        }
        case ':else if': case '@html': case '@render': case '@attach': case '...': emit(from, end); break;
        case ':else': case '@debug': break;
        default: if (scopes.length > 1) scopes.pop();
      }
      i = end;
    }
  } else {
    const open: { tag: string }[] = [];
    let i = text.search(/<template\b/i);
    for (; i >= 0 && i < text.length; i++) {
      const skip = free(i);
      if (skip >= 0) { i = skip - 1; continue; }
      if (text.startsWith('{{', i)) {
        const end = text.indexOf('}}', i + 2);
        if (end < 0) break;
        emit(i + 2, end);
        i = end + 1;
        continue;
      }
      if (text[i] !== '<') continue;
      const shut = /^<\/([\w.:-]+)\s*>/.exec(text.slice(i, i + 120));
      if (shut) {
        const at = open.findLastIndex((o) => o.tag === shut[1]);
        if (at >= 0) while (open.length > at) (open.pop(), scopes.pop());
        i += shut[0].length - 1;
        if (!open.length) { const next = text.slice(i).search(/<template\b/i); if (next < 0) break; i += next - 1; }
        continue;
      }
      const tag = /^<([A-Za-z][\w.:-]*)/.exec(text.slice(i, i + 120));
      if (!tag) continue;
      const top = !open.length;
      if (/^[A-Z][\w$]*$/.test(tag[1]!)) emit(i + 1, i + 1 + tag[1]!.length);
      // Öznitelikler; v-for'un tanıttığı adlar aynı öğenin öbür özniteliklerinde de geçerlidir.
      const attrs: { name: string; from: number; to: number }[] = [];
      const re = /\s+|([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?|\/(?!>)/y;
      re.lastIndex = i + tag[0].length;
      let last = re.lastIndex;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        last = re.lastIndex;
        const v = m[2] ?? m[3] ?? m[4];
        if (m[1] && v !== undefined) { const to = last - (m[4] === undefined ? 1 : 0); attrs.push({ name: m[1], from: to - v.length, to }); }
      }
      const self = text[last] === '/' || VOID.test(tag[1]!);
      scopes.push(new Set());
      if (!top)
        for (const pass of [true, false])
          for (const x of attrs) {
            const first = x.name === 'v-for' || /^(?:v-slot|#)/.test(x.name);
            if (first !== pass) continue;
            if (x.name === 'v-for') {
              const m = split(text, x.from, x.to, /\s(?:in|of)\s/y);
              if (!m) continue;
              emit(m.index + m[0].length, x.to);
              for (const n of names(text.slice(x.from, m.index))) scopes.at(-1)!.add(n);
            } else if (first) for (const n of names(text.slice(x.from, x.to))) scopes.at(-1)!.add(n);
            else if (/^(?::|@|v-)/.test(x.name) && x.name !== 'v-pre') {
              const value = text.slice(x.from, x.to);
              // `a = b; kaydet()` gibi deyimler parantez almaz.
              emit(x.from, x.to, !(/^(?:@|v-on)/.test(x.name) && /;|^\s*(?:if|for|const|let)\b/.test(value)) && text[x.from - 2] === '=');
            }
          }
      if (self) scopes.pop();
      else open.push({ tag: tag[1]! });
      i = last - 1;
    }
  }
  let markup = '', from = 0;
  for (const b of [...blocks, { from: text.length, to: text.length }]) {
    markup += text.slice(from, b.from);
    if (/^<style/i.test(text.slice(b.from, b.from + 6))) markup += text.slice(b.from, b.to);
    from = b.to;
  }
  return { code: out.join('') + ';export{}', markup: markup.replace(/\s+/g, ' ').trim() };
}

/** Vue'da bir <script>, şablonun içinde mi duruyor? */
function depthOfTemplate(text: string, at: number): number {
  const before = text.slice(0, at);
  return (before.match(/<template\b/gi)?.length ?? 0) - (before.match(/<\/template\s*>/gi)?.length ?? 0);
}
