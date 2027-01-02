// Paylaşılan tek HTML dosyasında çalışan, salt okunur harita.
import { fileOf, nameOf, type Edge } from '@fnatlas/core/model';
import { $, h, icon } from './dom.ts';
import { codeLines } from './highlight.ts';
import { num, setLang, t, type Key } from './i18n.ts';
import { logo } from './logo.ts';
import { MapView } from './map.ts';
import { unpack, type Shared } from './pack.ts';
import { search } from './search.ts';

const data = JSON.parse($('data').textContent!) as Shared, graph = unpack(data), notes = data.book?.notes ?? {}, tours = (data.book?.tours ?? []).filter((x) => x.stops.length);
setLang(data.lang);
const dark = matchMedia('(prefers-color-scheme: dark)'), paint = (): void => void (document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light');
paint();
const map = new MapView($('map'), $('over'), () => graph), panel = $('panel');
map.motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
dark.addEventListener('change', () => (paint(), map.readTheme()));
map.moves = data.moves;
map.setPins(new Map(Object.entries(notes).map(([id, n]) => [id, n.tags])));

const title = (id: string): string => (id.endsWith('/') ? id : nameOf(id));
const place = (id: string): string => {
  const s = graph.symbols.get(id);
  return s ? `${s.file}:${s.line}` : id.split('/').slice(0, -1).join('/');
};
const kind = (id: string): string => t(`kind.${graph.symbols.get(id)?.kind ?? (id.endsWith('/') ? 'folder' : 'file')}` as Key);
const flat = (name: Parameters<typeof icon>[0], label: string, onclick: () => void): HTMLElement => h('button', { class: 'flat', title: label, 'aria-label': label, onclick }, icon(name));
const goTo = (id: string): void => (select(id), map.flyTo(id));
const row = (id: string, certain: boolean): HTMLElement => h('button', { class: 'row', onclick: () => goTo(id) }, h('b', {}, title(id)), h('small', {}, place(id) || kind(id)), certain ? null : h('span', { class: 'tag maybe' }, t('legend.possible')));

/** Kutunun ve içindekilerin dışarıyla bağlantıları. */
function linksOf(id: string): { by: Edge[]; uses: Edge[] } {
  const inside = (x: string): boolean => (id.endsWith('/') ? x.startsWith(id) : x === id || (id.includes('#') ? x.startsWith(id + '.') : fileOf(x) === id));
  const by: Edge[] = [], uses: Edge[] = [];
  for (const e of graph.allEdges()) {
    const a = inside(e.from), b = inside(e.to);
    if (a && !b) uses.push(e);
    else if (b && !a) by.push(e);
  }
  return { by, uses };
}
function select(id: string | null): void {
  panel.hidden = !id;
  if (!id) return map.select(null, { type: 'none' });
  const { by, uses } = linksOf(id), s = graph.symbols.get(id), n = notes[id];
  map.select(id, { type: 'links', edges: [...by, ...uses] });
  const sect = (key: Key, none: Key, cls: string, list: Edge[], far: 'from' | 'to'): HTMLElement[] => {
    const seen = new Map<string, boolean>();
    for (const e of list) seen.set(e[far], (seen.get(e[far]) ?? false) || e.certain);
    const all = [...seen].sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0]));
    return [h('h3', { class: 'sect' }, h('i', { class: cls }), t(key), h('span', {}, num(all.length))), ...(all.length ? all.slice(0, 400).map(([x, c]) => row(x, c)) : [h('p', { class: 'note' }, t(none))]),
      ...(all.length > 400 ? [h('p', { class: 'note' }, t('impact.more', { n: all.length - 400 }))] : [])];
  };
  const text = id.endsWith('/') ? undefined : data.sources?.[fileOf(id)], from = s ? Math.max(0, s.line - 4) : 0, to = s ? s.endLine + 3 : 4000;
  panel.replaceChildren(
    h('div', { class: 'head' }, h('div', { class: 'line' }, h('h2', {}, title(id)), flat('close', t('panel.close'), () => select(null))), h('p', {}, `${kind(id)} · ${place(id) || id}`)),
    h('div', { class: 'scroll' },
      n && h('div', { class: 'noted' }, n.tags.length ? h('p', { class: 'muted' }, n.tags.join(', ')) : null, n.text),
      sect('panel.usedBy', 'panel.noUsedBy', 'by', by, 'from'), sect('panel.uses', 'panel.noUses', '', uses, 'to'),
      text === undefined ? null : [h('h3', { class: 'sect' }, t('panel.code')), h('div', { class: 'code' }, codeLines(text, from, Math.min(to, from + 4000), !/\.(?:[cm]?[jt]sx?|vue|svelte|py|go|cs|json|css|scss|html?)$/i.test(id.split('#')[0]!), fileOf(id)).map((l, i) =>
        h('div', { 'data-n': from + i + 1, class: s && from + i + 1 >= s.line && from + i + 1 <= s.endLine ? 'in' : '' }, l)))]),
  );
}
map.onPick = (b) => select(b && b.id ? b.id : null);
map.onStep = (b) => goTo(b.id);

// ---- arama ----
const input = h('input', { type: 'text', placeholder: t('search.placeholder'), 'aria-label': t('search.placeholder'), spellcheck: false, autocomplete: 'off' }), menu = h('div', { class: 'menu', id: 'results', hidden: true });
let hits: string[] = [], at = 0;
const mark = (): void => [...menu.children].forEach((x, i) => x.setAttribute('aria-selected', String(i === at)));
const choose = (id: string | undefined): void => {
  if (!id) return;
  menu.hidden = true;
  input.value = '';
  input.blur();
  goTo(id);
};
input.addEventListener('input', () => {
  hits = search(graph, input.value.trim());
  at = 0;
  menu.replaceChildren(...(hits.length ? hits.map((id) => h('div', { class: 'opt', onpointerdown: (e: Event) => (e.preventDefault(), choose(id)) }, h('b', {}, title(id)), h('span', { class: 'tag' }, kind(id)), h('small', {}, place(id)))) : [h('div', { class: 'opt muted' }, t('search.none', { q: input.value }))]));
  menu.hidden = !input.value.trim();
  mark();
});
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') choose(hits[at]);
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    at = Math.max(0, Math.min(hits.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
    mark();
    menu.children[at]?.scrollIntoView({ block: 'nearest' });
  }
});
input.addEventListener('blur', () => (menu.hidden = true));

// ---- tur ----
const card = h('section', { id: 'tour', hidden: true, 'aria-label': t('tour.playing') });
$('stage').append(card);
let tour: { i: number; at: number } | null = null;
function play(i: number, stop: number): void {
  const x = tours[i]!, s = x.stops[stop];
  if (!s) return;
  tour = { i, at: stop };
  const here = graph.has(s.id) || map.layout.byId.has(s.id), last = stop === x.stops.length - 1;
  if (here) goTo(s.id);
  card.hidden = false;
  const next = h('button', { class: 'btn main', onclick: () => (last ? end() : play(i, stop + 1)) }, t(last ? 'tour.finish' : 'tour.next'));
  card.replaceChildren(h('div', { class: 'bar' }, h('h2', {}, x.name), h('span', { class: 'muted' }, t('tour.at', { n: stop + 1, all: x.stops.length })), flat('close', t('tour.stop'), end)),
    h('strong', {}, title(s.id)), h('p', {}, here ? s.text || notes[s.id]?.text || '' : t('tour.gone')),
    h('div', { class: 'acts' }, h('button', { class: 'btn', disabled: stop === 0, onclick: () => play(i, stop - 1) }, t('tour.back')), next));
  next.focus({ preventScroll: true });
  $('live').textContent = `${title(s.id)}. ${s.text}`;
}
function end(): void {
  tour = null;
  card.hidden = true;
}

addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'k') (e.preventDefault(), input.focus());
  else if (tour && (e.key === 'PageDown' || e.key === 'PageUp')) (e.preventDefault(), play(tour.i, tour.at + (e.key === 'PageDown' ? 1 : -1)));
  else if (e.key === 'Escape') {
    if (!menu.hidden) input.blur();
    else if (tour) end();
    else select(null);
  }
});

$('top').append(h('div', { class: 'brand' }, logo(), h('b', { id: 'name' }, data.title)), h('div', { class: 'find' }, icon('search'), input, h('kbd', {}, 'Ctrl K'), menu),
  h('div', { class: 'right' }, tours.map((x, i) => h('button', { class: 'btn', onclick: () => play(i, 0) }, icon('play'), x.name))));
$('tools').append(flat('plus', t('map.zoomIn'), () => map.zoom(1.4)), flat('minus', t('map.zoomOut'), () => map.zoom(1 / 1.4)), flat('fit', t('map.fit'), () => map.fit()));
$('over').setAttribute('aria-label', t('map.label'));
const edges = graph.allEdges();
$('status').append(h('span', {}, t('share.counts', { files: graph.results.size, symbols: graph.symbols.size, links: edges.length, possible: edges.filter((e) => !e.certain).length })),
  h('span', { class: 'push' }, t('share.made', { date: data.date })), h('span', { class: 'key' }, h('i'), t('legend.certain')), h('span', { class: 'key' }, h('i', { class: 'maybe' }), t('legend.possible')));
map.rebuild(false);
