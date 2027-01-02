type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Kısa öğe kurucu. Metinler her zaman düz metin olarak eklenir. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k in el && k !== 'list' && !k.startsWith('aria')) (el as unknown as Props)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.flat().filter((c): c is Node | string => !!c || c === ''));
  return el;
}
export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const ICONS: Record<string, string> = {
  search: 'M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm3.6-1.4L14 14',
  close: 'M3.5 3.5l9 9m0-9l-9 9',
  history: 'M2.5 8a5.5 5.5 0 1 0 1.8-4.1M2.5 2.5v2.6h2.6M8 5v3.2l2.2 1.3',
  gear: 'M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM8 1.6v1.8m0 9.2v1.8M1.6 8h1.8m9.2 0h1.8M3.5 3.5l1.3 1.3m6.4 6.4 1.3 1.3m0-9-1.3 1.3M4.8 11.2l-1.3 1.3',
  chevron: 'M4 6l4 4 4-4',
  fit: 'M2.5 6V2.5H6m4 0h3.5V6m0 4v3.5H10m-4 0H2.5V10',
  move: 'M8 2v12M2 8h12M6 4l2-2 2 2M6 12l2 2 2-2M4 6 2 8l2 2M12 6l2 2-2 2',
  note: 'M3 2.5h10v7.500L9.500 13.500H3ZM13 10H9.500v3.500M5.500 5.500h5M5.500 8h3',
  pen: 'M3 13l.700-3L11 2.700 13.300 5 6 12.300Z',
  up: 'M4 10l4-4 4 4',
  save: 'M8 2v8M5 7l3 3 3-3M3 13h10',
  load: 'M8 10V2M5 5l3-3 3 3M3 13h10',
  record: 'M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  share: 'M11.500 5.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM4.500 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM11.500 14.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6.300 7.100l3.500-2.400M6.300 8.900l3.500 2.400',
  refresh: 'M13.5 8a5.5 5.5 0 1 1-1.7-4M13.5 2v3h-3',
  play: 'M5 3.2v9.6L12.5 8Z',
  pause: 'M5.500 3.500v9M10.500 3.500v9',
  plus: 'M8 3v10M3 8h10',
  minus: 'M3 8h10',
  bug: 'M5 6.5a3 3 0 0 1 6 0V10a3 3 0 0 1-6 0ZM5 8H2m12 0h-3M5.3 5.2 3 3.2m7.7 2L13 3.2M5.3 11.2 3 13.2m7.7-2 2.3 2',
  mini: 'M2 3.5h12v9H2Zm6.5 5H12v2H8.5Z',
  link: 'M6.5 9.5 9.5 6.5M7 4.5l1.3-1.3a2.7 2.7 0 0 1 3.8 3.8L11 8.3M9 11.5l-1.3 1.3A2.7 2.7 0 0 1 3.900 9L5 7.700',
  folder: 'M2 4.2V12a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V5.8a1 1 0 0 0-1-1H8L6.4 3H3a1 1 0 0 0-1 1.2Z',
  external: 'M6.5 3.5H3v9.5h9.5V9.5M9 2.5h4.5V7m0-4.5L7.5 8.5',
  spark: 'M8 2v3m0 6v3M2 8h3m6 0h3M4 4l1.6 1.6m4.8 4.8L12 12m0-8-1.6 1.6M5.6 10.4 4 12',
  route: 'M4 12.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm8-6a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM5.5 11H9a2 2 0 0 0 0-4H7a2 2 0 0 1 0-4h3.5',
};
export function icon(name: keyof typeof ICONS): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICONS[name]!);
  svg.append(p);
  return svg;
}
