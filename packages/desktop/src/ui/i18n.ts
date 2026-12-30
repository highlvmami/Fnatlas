import en from './locales/en.json' with { type: 'json' };
import tr from './locales/tr.json' with { type: 'json' };

export type Key = keyof typeof tr;
export type Lang = 'tr' | 'en';
let lang: Lang = 'tr';
let strings: Record<Key, string> = tr;
export function setLang(l: Lang): void {
  lang = l;
  strings = l === 'tr' ? tr : en;
  document.documentElement.lang = l;
}

export const t = (key: Key, vars: Record<string, string | number> = {}): string => (strings[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => (typeof vars[k] === 'number' ? num(vars[k]) : String(vars[k] ?? '')));
export const num = (n: number): string => n.toLocaleString(lang);
export const clock = (time: number): string => {
  const d = new Date(time), same = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(lang, same ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
