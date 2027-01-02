import type { Pair, Revision, Timeline } from '@fnatlas/core';
import { Graph } from '@fnatlas/core/graph';
import type { FileResult } from '@fnatlas/core/model';
import type { Bridge } from '../api.ts';
import { h, icon } from './dom.ts';
import type { Tint } from './gl.ts';
import { num, t } from './i18n.ts';
import type { Box } from './layout.ts';

type El = HTMLElement | null;
type Rgb = [number, number, number];
interface Deps {
  bridge: Bridge;
  /** Birden çok repo açık. */
  many: () => boolean;
  graph: () => Graph;
  row: (id: string, onclick: () => void, ...extra: El[]) => HTMLElement;
  flat: (name: Parameters<typeof icon>[0], label: string, onclick: () => void) => HTMLButtonElement;
  long: (items: HTMLElement[], step?: number) => HTMLElement[];
  goTo: (id: string) => void;
  light: (ids: string[]) => void;
  day: (seconds: number) => string;
  color: (name: string) => Rgb;
  again: () => void;
  /** Yeni commit'ler okunacak; saklanan geçmişler atılır. */
  fresh: () => void;
  /** Haritayı geçmişteki dosyalarla kurar; null bugüne döner. */
  show: (g: Graph | null) => void;
  paint: (f: (b: Box) => Tint | null, present: string[]) => void;
}
export interface PastTab {
  render: (side: HTMLElement) => void;
  open: () => void;
  leave: () => void;
  reset: () => void;
  /** Haritada geçmişteki bir dosyaya basıldı. */
  pick: (id: string | null) => void;
  /** Dosyayla birlikte değişenler; liste gelince again çağrılır. */
  partners: (file: string) => { file: string; pair: Pair }[] | null;
  active: () => boolean;
}
/** Kaba satır sayısı: kutu büyüklüğü için yeterli. */
const lines = (bytes: number): number => Math.max(1, Math.round(bytes / 35));

/** "Geçmiş" sekmesi: zaman çubuğu ve hep birlikte değişen dosyalar. */
export function pastTab(d: Deps): PastTab {
  let line: Timeline | 'error' | null = null, pairs: Pair[] | 'error' | null = null, at = 0, timer = 0, whole: Graph | null = null, picked: string | null = null, run = 0;
  let asked = false, askedPairs = false;
  const now = (): boolean => !line || line === 'error' || at >= line.points.length;
  /** Dosyanın o noktadaki boyutu ve o noktada değişip değişmediği. */
  const state = (list: [number, number][]): { bytes: number; before: number; here: boolean } => {
    let bytes = 0, before = 0, here = false;
    for (const [p, b] of list) if (p <= at) ((before = p === at ? bytes : b), (here = p === at), (bytes = b));
    return { bytes, before, here };
  };
  function move(to: number): void {
    if (!line || line === 'error') return;
    at = Math.max(0, Math.min(line.points.length, to));
    if (now()) {
      if (whole) (d.show(null), (whole = null));
      return d.again();
    }
    if (!whole) {
      whole = new Graph();
      for (const [path, list] of Object.entries(line.files)) whole.set({ file: { path, lines: lines(Math.max(...list.map((x) => x[1]))), analyzed: true, unresolved: 0 }, symbols: [], edges: [], bodyHash: '', props: [] } satisfies FileResult);
      d.show(whole);
    }
    const absent = d.color('map-folder2'), fresh = d.color('layer-tested'), changed = d.color('lit'), tints = new Map<string, Tint>(), present: string[] = [];
    for (const [f, list] of Object.entries(line.files)) {
      const s = state(list);
      if (!s.bytes) {
        tints.set(f, [...absent, 0.9]); // yeri boş durur, harita kaymaz
        continue;
      }
      present.push(f);
      if (s.here) tints.set(f, s.before ? [...changed, 0.5] : [...fresh, 0.6]);
    }
    d.paint((b) => tints.get(b.id) ?? null, present);
    d.again();
  }
  const stop = (): void => (clearInterval(timer), void (timer = 0));
  function play(): void {
    if (timer) return stop(), d.again();
    if (now()) at = -1;
    timer = window.setInterval(() => (move(at + 1), now() && (stop(), d.again())), 900);
    move(at + 1);
  }
  async function load(): Promise<void> {
    const mine = ++run;
    asked = true;
    const r = await d.bridge.invoke('query', 'timeline');
    if (mine !== run) return;
    line = 'ok' in r && r.ok.points.length ? r.ok : 'error';
    if (line !== 'error') at = line.points.length;
    d.again();
  }
  async function loadPairs(): Promise<void> {
    const mine = run;
    askedPairs = true;
    const r = await d.bridge.invoke('query', 'together');
    if (mine !== run && asked) return void (askedPairs = false);
    pairs = 'ok' in r ? r.ok : 'error';
    d.again();
  }
  function growth(l: Timeline): HTMLElement {
    const W = 280, H = 56, NS = 'http://www.w3.org/2000/svg', top = Math.max(...l.points.map((p) => p.files)), n = l.points.length;
    const x = (i: number): number => 8 + (i / n) * (W - 16), y = (v: number): number => H - 2 - (v / top) * (H - 8);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'growth');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', t('past.growth', { from: l.points[0]!.files, to: l.points.at(-1)!.files }));
    const add = (tag: string, a: Record<string, string | number>): void => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); svg.append(e); };
    const line = [...l.points.map((p, i) => `${x(i)},${y(p.files)}`), `${x(n)},${y(l.points.at(-1)!.files)}`];
    add('polygon', { points: `${x(0)},${H} ${line.join(' ')} ${x(n)},${H}`, class: 'area' });
    add('polyline', { points: line.join(' '), class: 'line' });
    add('line', { x1: x(at), x2: x(at), y1: 0, y2: H, class: 'here' });
    svg.addEventListener('click', (e) => { const r = svg.getBoundingClientRect(); stop(); move(Math.round((((e.clientX - r.left) / r.width) * W - 8) / (W - 16) * n)); });
    return svg as unknown as HTMLElement;
  }
  function timebox(): El[] {
    if (line === null) return [h('progress', { 'aria-label': t('risk.loading') })];
    if (line === 'error') return [h('p', { class: 'note' }, t(d.many() ? 'past.multi' : 'past.none'))];
    const l = line, p = l.points[at], range = h('input', { type: 'range', min: '0', max: String(l.points.length), 'aria-label': t('past.title'), 'aria-valuetext': p ? `${d.day(p.time)}, ${p.subject}` : t('past.now'), oninput: () => (stop(), move(Number(range.value))) });
    range.value = String(at);
    const out: El[] = [
      growth(l),
      h('div', { class: 'time' }, d.flat(timer ? 'pause' : 'play', t(timer ? 'past.pause' : 'past.play'), play), range),
      h('div', { class: 'sum' }, h('strong', {}, p ? d.day(p.time) : t('past.now')), p ? h('p', { class: 'said' }, p.subject) : null, h('span', { class: 'muted' }, p ? t('past.at', { nth: p.nth, total: l.total, files: p.files }) : t('past.help', { n: l.points.length, total: l.total }))),
    ];
    if (!p) return out;
    const born: string[] = [], gone: string[] = [], changed: string[] = [];
    for (const [f, list] of Object.entries(l.files)) { const s = state(list); if (s.here) (s.bytes ? (s.before ? changed : born) : gone).push(f); }
    const list = (key: 'past.born' | 'past.changed' | 'past.gone', cls: string, files: string[]): void => {
      if (files.length) out.push(h('div', { class: 'group' }, h('i', { class: 'dot ' + cls }), t(key), h('span', {}, num(files.length))), ...d.long(files.sort().map((f) => h('button', { class: 'row', title: f, 'aria-current': String(f === picked), onclick: () => (key === 'past.gone' ? undefined : d.light([f])) }, h('b', {}, f.split('/').pop()!), h('small', {}, f.split('/').slice(0, -1).join('/')))), 10));
    };
    if (picked && l.files[picked]) {
      const own = l.files[picked]!, s = state(own), first = l.points[own[0]![0]]!, f = picked;
      out.push(h('div', { class: 'copy' }, h('p', {}, h('b', {}, f.split('/').pop()!)), h('p', { class: 'muted' }, s.bytes ? t('past.file', { n: lines(s.bytes), day: d.day(first.time), times: own.filter((x) => x[1]).length }) : t('past.absent')), d.graph().has(f) ? h('button', { class: 'text', onclick: () => d.goTo(f) }, t('past.open')) : h('p', { class: 'muted' }, t('past.lost'))));
    }
    list('past.born', 'tested', born);
    list('past.changed', '', changed);
    list('past.gone', 'untested', gone);
    return out;
  }
  const linked = (a: string, b: string): boolean => {
    const g = d.graph(), touches = (x: string, y: string): boolean => [x, ...(g.results.get(x)?.symbols.map((s) => s.id) ?? [])].some((id) => g.uses(id).some((e) => e.to === y || e.to.startsWith(y + '#')));
    return touches(a, b) || touches(b, a);
  };
  function pairList(): El[] {
    if (pairs === null) return [h('progress', { 'aria-label': t('risk.loading') })];
    if (pairs === 'error' || !pairs.length) return [h('p', { class: 'note' }, t('pairs.none'))];
    const g = d.graph(), code = (f: string): boolean => !!g.results.get(f)?.file.analyzed;
    return [h('p', { class: 'note' }, t('pairs.note')), ...d.long(pairs.filter((p) => g.has(p.a) && g.has(p.b)).slice(0, 300).map((p) => h('button', { class: 'row', title: `${p.a}\n${p.b}`, onclick: () => (stop(), move(Infinity), d.light([p.a, p.b])) }, h('b', {}, `${p.a.split('/').pop()} ↔ ${p.b.split('/').pop()}`), h('small', {}, t('pairs.n', { n: p.n, na: p.na, nb: p.nb })), code(p.a) && code(p.b) && !linked(p.a, p.b) ? h('span', { class: 'tag', title: t('pairs.hidden.note') }, t('pairs.hidden')) : null)), 15)];
  }
  const tab: PastTab = {
    render(side) {
      const focus = side.contains(document.activeElement) ? document.activeElement!.matches('input[type=range]') ? 'input[type=range]' : document.activeElement!.closest('.time') ? '.time button' : null : null;
      side.replaceChildren(h('div', { class: 'scroll past' }, h('div', { class: 'bar' }, h('h2', {}, t('past.title')), d.flat('refresh', t('past.refresh'), () => (tab.leave(), tab.reset(), d.fresh(), tab.open(), d.again()))), timebox(), h('h3', { class: 'sect' }, t('pairs.title'), h('span', {}, Array.isArray(pairs) ? num(pairs.length) : '')), pairList()));
      if (focus) side.querySelector<HTMLElement>(focus)?.focus();
    },
    open() {
      if (!asked) void load();
      if (!askedPairs) void loadPairs();
    },
    leave() {
      stop();
      picked = null;
      if (whole) {
        whole = null;
        if (line && line !== 'error') at = line.points.length;
        d.show(null);
      }
    },
    reset() {
      stop();
      run++;
      line = pairs = whole = picked = null;
      asked = askedPairs = false;
    },
    pick: (id) => ((picked = id && line && line !== 'error' && line.files[id] ? id : null), d.again()),
    partners(file) {
      if (!askedPairs) void loadPairs();
      if (!Array.isArray(pairs)) return null;
      return pairs.filter((p) => p.a === file || p.b === file).map((pair) => ({ file: pair.a === file ? pair.b : pair.a, pair })).filter((x) => d.graph().has(x.file));
    },
    active: () => whole !== null,
  };
  return tab;
}

/** Yan paneldeki fonksiyon geçmişi. */
export function revisions(list: Revision[], day: (s: number) => string): HTMLElement[] {
  if (!list.length) return [h('p', { class: 'note' }, t('evo.none'))];
  return list.flatMap((r) => {
    const box = h('div', { class: 'item' }), plus = r.diff.filter((x) => x.startsWith('+')).length, minus = r.diff.filter((x) => x.startsWith('-')).length;
    const button = h('button', { class: 'row', 'aria-expanded': 'false', title: `${r.hash.slice(0, 10)} · ${r.author}`, onclick: () => {
      const on = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(on));
      if (on) box.append(h('pre', { class: 'diff' }, r.diff.map((x) => h('span', { class: x.startsWith('+') ? 'plus' : x.startsWith('-') ? 'minus' : x.startsWith('@@') ? 'at' : '' }, (x || ' ') + '\n'))));
      else box.querySelector('.diff')?.remove();
    } }, h('b', { class: 'plain' }, r.subject || r.hash.slice(0, 7)), h('small', {}, `${day(r.time)} · ${r.author}`), h('span', { class: 'tag' }, `+${plus} −${minus}`));
    box.append(button);
    return [box, ...(r.movedFrom ? [h('p', { class: 'note' }, t('evo.moved', { from: `${r.movedFrom.file} · ${r.movedFrom.name}` }), ' ', h('span', { class: 'tag maybe' }, t('legend.possible')))] : [])];
  });
}
