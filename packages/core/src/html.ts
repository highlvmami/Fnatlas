import path from 'node:path';
import { relative } from './extract.ts';
import type { Dom, Facts } from './facts.ts';
import type { Edge, FileResult } from './model.ts';

const plain = (s: string): string => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 60);
const attrs = (s: string): Map<string, string> => new Map([...s.matchAll(/([\w:@.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)].map((m) => [m[1]!.toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '']));

/** HTML dosyasının çağırdığı betikler, düğmeleri ve formları. Sayfaya gömülü <script> kodu henüz çözülmez. */
export function linkHtml(file: string, text: string, roots: string[], has: (f: string) => boolean): FileResult {
  const edges: Edge[] = [];
  const blank = (m: string): string => m.replace(/[^\n]/g, ' ');
  const live = text.replace(/<!--[\s\S]*?-->/g, blank);
  const lineOf = (i: number): number => live.slice(0, i).split('\n').length;
  for (const m of live.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    const src = m[1]!.replace(/[?#].*$/, '');
    if (/^(?:[a-z]+:)?\/\//i.test(src)) continue;
    const to = src.startsWith('/') ? roots.map((r) => path.posix.join(r, src)).find(has) : (relative(file, './' + src, has) ?? undefined);
    if (to && !edges.some((e) => e.to === to)) edges.push({ from: file, to, kind: 'import', certain: true, reason: 'script-tag', line: lineOf(m.index), count: 1 });
  }
  const facts: Facts = { blocks: [], calls: [], listeners: [], routers: [], routes: [], sql: [], env: [], loops: [], denies: [], inner: [], handed: [] };
  const dom: Dom[] = [];
  const body = live.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, blank);
  for (const m of body.matchAll(/<([a-z][\w-]*)((?:\s+[^<>]*?(?:"[^"]*"|'[^']*')?)*)\s*\/?>/gi)) {
    const tag = m[1]!.toLowerCase();
    if (!m[2]!.trim()) continue;
    const a = attrs(m[2]!);
    const rest = body.slice(m.index + m[0].length, m.index + m[0].length + 4000);
    const inside = rest.slice(0, Math.max(0, rest.search(new RegExp(`</${tag}\\b`, 'i'))));
    // Formun yazısı gönderme düğmesininkidir.
    const said = tag === 'form' ? plain(/<button\b(?![^>]*type\s*=\s*["']?button)[^>]*>([\s\S]*?)<\/button>/i.exec(inside)?.[1] ?? '') || (/<input\b[^>]*type\s*=\s*["']submit["'][^>]*\bvalue\s*=\s*["']([^"']+)/i.exec(inside)?.[1] ?? '') : /^(?:button|a|label|summary)$/.test(tag) ? plain(inside) : '';
    const name = said || a.get('aria-label') || a.get('title') || a.get('placeholder') || '';
    const line = lineOf(m.index);
    if (a.get('id') && name) dom.push({ id: a.get('id')!, tag, text: name, line });
    for (const [k, v] of a) if (/^on[a-z]+$/.test(k) && v) {
      const names = [...v.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)].map((x) => x[1]!).filter((x) => !/^(?:if|for|while|return|function|alert|confirm)$/.test(x));
      if (names.length) facts.listeners.push({ from: file, line, in: -1, event: k.slice(2), label: name || (a.get('id') ? '#' + a.get('id') : `<${tag}>`), h: { names } });
    }
    if (tag === 'form' && a.get('action')) {
      const f = facts.blocks.push({ from: file, line, in: -1, to: [], p: [] }) - 1;
      facts.calls.push({ from: file, line, in: f, to: [], net: 'form', args: [{ s: [a.get('action')!], m: [(a.get('method') || 'get').toUpperCase()] }] });
      facts.listeners.push({ from: file, line, in: -1, event: 'submit', label: name || '<form>', h: { f } });
    }
  }
  if (dom.length) facts.dom = dom;
  return { file: { path: file, lines: text.split('\n').length, analyzed: true, unresolved: 0 }, symbols: [], edges, bodyHash: '', props: [], ...(dom.length || facts.listeners.length || facts.calls.length ? { facts } : {}) };
}
