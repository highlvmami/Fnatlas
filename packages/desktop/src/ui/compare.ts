import type { Branches, Clash, Comparison } from '@fnatlas/core';
import type { Graph } from '@fnatlas/core/graph';
import { fileOf, nameOf } from '@fnatlas/core/model';
import type { AppEvent, Bridge } from '../api.ts';
import { h, icon } from './dom.ts';
import type { Tint } from './gl.ts';
import { num, t } from './i18n.ts';
import type { Box } from './layout.ts';

type El = HTMLElement | null;
type Rgb = [number, number, number];
interface Deps {
  bridge: Bridge;
  graph: () => Graph;
  row: (id: string, onclick: () => void, ...extra: El[]) => HTMLElement;
  tag: (certain: boolean) => El;
  flat: (name: Parameters<typeof icon>[0], label: string, onclick: () => void) => HTMLButtonElement;
  long: (items: HTMLElement[], step?: number) => HTMLElement[];
  goTo: (id: string) => void;
  allowed: (certain: boolean) => boolean;
  color: (name: string) => Rgb;
  again: () => void;
  /** Haritayı iki branch'in renkleriyle boyar; null eski boyaya döner. */
  paint: (f: ((b: Box) => Tint | null) | null) => void;
}
export interface CompareView {
  render: (side: HTMLElement) => void;
  enter: () => void;
  leave: () => void;
  reset: () => void;
  active: () => boolean;
  on: (e: Extract<AppEvent, { type: 'compare' }>) => void;
}

/** Commit riski sekmesindeki branch karşılaştırması. */
export function compareView(d: Deps): CompareView {
  let on = false, list: Branches | 'error' | null = null, a = '', b = '', busy: number | null = null, result: Comparison | null = null, error = '', run = 0;
  const here = (id: string): string => (d.graph().has(id) ? id : fileOf(id));

  async function load(): Promise<void> {
    const mine = ++run, r = await d.bridge.invoke('query', 'branches');
    if (mine !== run) return;
    list = 'ok' in r && r.ok.list.length ? r.ok : 'error';
    if (list !== 'error') {
      const names = list.list.map((x) => x.name), usual = ['main', 'master'].find((x) => names.includes(x) && x !== (list as Branches).current);
      if (!names.includes(a)) a = list.current && names.includes(list.current) ? list.current : names[0]!;
      if (!names.includes(b) || a === b) b = usual && usual !== a ? usual : (names.find((x) => x !== a) ?? a);
    }
    if (on) d.again();
  }
  function start(): void {
    result = null;
    error = '';
    busy = 0;
    d.paint(null);
    void d.bridge.invoke('startCompare', a, b);
    d.again();
  }
  function paint(): void {
    if (!result) return d.paint(null);
    const marks = new Map<string, number>(), mark = (id: string, bit: number): void => {
      // Kapalı kutuda da görünsün diye dosyasına da işlenir.
      for (const x of new Set([here(id), fileOf(id)])) marks.set(x, (marks.get(x) ?? 0) | bit);
    };
    result.sides.forEach((s, i) => s.changed.forEach((c) => mark(c.id, i + 1)));
    for (const c of result.clashes) if (c.kind !== 'touch' && d.allowed(c.certain)) mark(c.id, 4);
    const tints: Record<number, Tint> = { 1: [...d.color('layer-churn'), 0.6], 2: [...d.color('layer-complexity'), 0.6], 3: [...d.color('layer-untested'), 0.45] }, bad: Tint = [...d.color('layer-untested'), 0.85];
    d.paint((box) => {
      const m = marks.get(box.id);
      return m ? (m & 4 ? bad : tints[m]!) : null;
    });
  }
  const pick = (value: string, label: string, set: (v: string) => void): HTMLElement => {
    const s = h('select', { 'aria-label': label, disabled: busy !== null, onchange: () => (set(s.value), d.again()) }, (list as Branches).list.map((x) => h('option', { value: x.name, selected: x.name === value }, x.name)));
    return h('label', {}, label, s);
  };
  function clashRow(c: Clash, r: Comparison): HTMLElement {
    const el = d.row(c.id, () => d.goTo(here(c.id)), d.tag(c.certain)), small = el.children[1]!;
    const mine = r.sides[c.side].name, other = r.sides[c.side === 0 ? 1 : 0].name;
    small.className = 'wrap';
    small.textContent = `${t(`compare.why.${c.kind}`, { mine, other, target: nameOf(c.target), given: c.given ?? 0, need: c.params ? (c.params.max === null ? `${c.params.min}+` : c.params.min === c.params.max ? c.params.min : `${c.params.min}-${c.params.max}`) : '' })} (${fileOf(c.id)}:${c.line})`;
    return el;
  }
  function found(r: Comparison): El[] {
    const out: El[] = [], seen = r.clashes.filter((c) => d.allowed(c.certain)), serious = seen.filter((c) => c.kind !== 'touch').length;
    out.push(h('div', { class: 'sum' }, h('strong', { class: 'level ' + (serious ? 'high' : 'low') }, t(serious ? 'compare.found' : 'compare.clean', { n: serious })), h('p', {}, t('compare.note'))));
    for (const [kind, cls] of [['gone', 'bad'], ['call', 'bad'], ['same', 'untested'], ['touch', 'h3']] as const) {
      const some = seen.filter((c) => c.kind === kind);
      if (some.length) out.push(h('div', { class: 'group' }, h('i', { class: 'dot ' + cls }), t(`compare.${kind}`), h('span', {}, num(some.length))), ...d.long(some.map((c) => clashRow(c, r)), 15));
    }
    r.sides.forEach((s, i) => {
      const n = s.items.filter((x) => x.depth > 0 && d.allowed(x.certain)).length;
      out.push(
        h('h3', { class: 'sect' }, h('i', { class: 'swatch ' + (i ? 'complexity' : 'churn') }), s.name),
        h('p', { class: 'note' }, t('compare.side', { commits: s.commits, files: s.files.length, changed: s.changed.length, n })),
        ...d.long(s.changed.map((c) => d.row(c.id, () => d.goTo(here(c.id)), c.change === 'changed' ? null : h('span', { class: 'tag' }, t(c.change === 'added' ? 'impact.added' : 'impact.removed')))), 8),
      );
    });
    return out;
  }
  const view: CompareView = {
    render(side) {
      const body: El[] = [];
      if (list === null) body.push(h('progress', { 'aria-label': t('risk.loading') }));
      else if (list === 'error' || list.list.length < 2) body.push(h('p', { class: 'note' }, t('compare.few')));
      else body.push(
        h('div', { class: 'pair' }, pick(a, t('compare.first'), (v) => (a = v)), pick(b, t('compare.second'), (v) => (b = v)),
          busy === null ? h('button', { class: 'btn main', disabled: a === b, onclick: start }, t('compare.run')) : h('button', { class: 'btn', onclick: () => (void d.bridge.invoke('stopCompare'), (busy = null), d.again()) }, t('tests.stop'))),
        busy !== null ? h('progress', { max: 2, value: busy || undefined, 'aria-label': t('risk.loading') }) : null,
        error ? h('p', { class: 'note bad' }, error === 'worker' ? t('error.worker') : error) : null,
        ...(result ? found(result) : busy === null && !error ? [h('p', { class: 'note' }, t('compare.help'))] : []),
      );
      side.replaceChildren(h('div', { class: 'scroll' }, h('div', { class: 'bar' }, h('h2', {}, t('compare.title')), d.flat('close', t('compare.close'), () => (view.leave(), d.again()))), body));
    },
    enter() {
      on = true;
      void load();
      paint();
      d.again();
    },
    leave() {
      if (!on) return;
      on = false;
      d.paint(null);
    },
    reset() {
      run++;
      on = false;
      list = result = busy = null;
      a = b = error = '';
    },
    active: () => on,
    on(e) {
      if (e.state === 'step') busy = e.done;
      else {
        busy = null;
        if (e.state === 'done') result = e.result;
        else error = e.message;
        if (on) paint();
      }
      if (on) d.again();
    },
  };
  return view;
}
