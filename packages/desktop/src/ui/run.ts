import type { Graph } from '@fnatlas/core/graph';
import type { ImpactItem } from '@fnatlas/core/model';
import type { Recording, RecordJob } from '@fnatlas/core';
import type { AppEvent, Bridge } from '../api.ts';
import { h, icon } from './dom.ts';
import { clock, num, t } from './i18n.ts';

type El = HTMLElement | null;
interface Deps {
  bridge: Bridge;
  graph: () => Graph;
  selected: () => string | null;
  row: (id: string, onclick: () => void, ...extra: El[]) => HTMLElement;
  title: (id: string) => string;
  flat: (name: Parameters<typeof icon>[0], label: string, onclick: () => void) => HTMLButtonElement;
  long: (items: HTMLElement[], step?: number) => HTMLElement[];
  goTo: (id: string) => void;
  findPath: (from: string, to: string) => void;
  /** Haritada yakar; boş liste söndürür. */
  light: (items: ImpactItem[]) => void;
  say: (text: string) => void;
  again: () => void;
}
export interface RunView {
  render: (side: HTMLElement) => void;
  open: () => void;
  leave: () => void;
  reset: () => void;
  on: (e: Extract<AppEvent, { type: 'record' }>) => void;
  busy: () => boolean;
  last: () => Recording | null;
  move: (to: number) => void;
}
const ms = (v: number): string => (v >= 1000 ? t('run.sec', { n: num(Math.round(v / 100) / 10) }) : t('run.ms', { n: v < 10 ? v : Math.round(v) }));

/** "Çalışma kaydı": kullanıcı başlatınca gerçek çağrıları toplar ve haritada oynatır. */
export function runView(d: Deps): RunView {
  let kinds: { dir: string; name: string; command: string }[] | null = null, rec: Recording | null = null, asked = false, kind: RecordJob['kind'] = 'script', pick = 0, url = 'localhost:3000';
  let live: { what: string; from: number; seen: Set<string>; out: string; trail: string[][] } | null = null, error = '', output = '', code: number | null = null, at = -1, timer = 0, tickTimer = 0;

  /** Son adım en parlak, öncekiler sönerek kalır. */
  const glow = (trail: string[][]): void => {
    const g = d.graph(), best = new Map<string, ImpactItem>();
    trail.slice(-4).reverse().forEach((ids, depth) => ids.forEach((id) => g.has(id) && !best.has(id) && best.set(id, { id, depth, certain: true, via: null })));
    d.light([...best.values()]);
  };
  const all = (): void => d.light(rec ? Object.keys(rec.places).filter((id) => d.graph().has(id)).map((id) => ({ id, depth: id.includes('#') ? 0 : 2, certain: true, via: null })) : []);
  const stop = (): void => (clearInterval(timer), void (timer = 0));
  function move(to: number): void {
    if (!rec) return;
    at = Math.max(-1, Math.min(rec.steps.length - 1, to));
    if (at < 0) all();
    else glow(rec.steps.slice(Math.max(0, at - 3), at + 1).map((s) => s.ids));
    d.again();
  }
  function play(): void {
    if (timer) return stop(), d.again();
    if (!rec) return;
    if (at >= rec.steps.length - 1) at = -1;
    timer = window.setInterval(() => {
      move(at + 1);
      if (rec && at >= rec.steps.length - 1) (stop(), d.again());
    }, 260);
    move(at + 1);
  }
  const fileJob = (): string | null => {
    const id = d.selected(), f = id && !id.endsWith('/') ? id.split('#')[0]! : null;
    return f && /\.[cm]?[jt]s$/.test(f) && !f.endsWith('.d.ts') ? f : null;
  };
  const job = (): RecordJob | null => {
    if (kind === 'page') return url.trim() ? { kind, url: url.trim() } : null;
    if (kind === 'file') return fileJob() ? { kind, file: fileJob()! } : null;
    const s = kinds?.[pick];
    return s ? { kind: 'script', dir: s.dir, name: s.name } : null;
  };
  function begin(): void {
    const j = job();
    if (!j || live) return;
    stop();
    error = output = '';
    d.light([]);
    void d.bridge.invoke('record', j);
  }
  const option = (value: RecordJob['kind'], label: string): HTMLElement => h('label', {}, h('input', { type: 'radio', name: 'what', value, checked: kind === value, onchange: () => ((kind = value), d.again()) }), label);

  function setup(): El[] {
    const j = job();
    let field: HTMLElement;
    if (kind === 'script') {
      const s: HTMLSelectElement = h('select', { 'aria-label': t('run.script'), onchange: () => ((pick = Number(s.value)), d.again()) }, (kinds ?? []).map((k, i) => h('option', { value: String(i), selected: i === pick }, k.dir === '.' ? k.name : `${k.name} (${k.dir})`)));
      field = kinds?.length ? h('div', {}, s, h('p', { class: 'muted cmd' }, kinds[pick]?.command ?? '')) : h('p', { class: 'muted' }, t(kinds ? 'run.noScripts' : 'risk.loading'));
    } else if (kind === 'file') field = h('p', { class: fileJob() ? 'cmd' : 'muted' }, fileJob() ? `node ${fileJob()}` : t('run.pickFile'));
    else {
      const i: HTMLInputElement = h('input', { type: 'text', value: url, 'aria-label': t('run.address'), spellcheck: false, oninput: () => ((url = i.value), (go.disabled = !url.trim())), onkeydown: (e: KeyboardEvent) => e.key === 'Enter' && begin() });
      field = h('div', {}, i, h('p', { class: 'muted' }, t('run.pageHelp')));
    }
    const go = h('button', { class: 'btn main', disabled: !j, onclick: begin }, icon('play'), t('run.start'));
    return [h('p', { class: 'note' }, t('run.help')), h('div', { class: 'pad' }, h('div', { class: 'kinds', role: 'radiogroup', 'aria-label': t('run.what') }, option('script', t('run.script')), option('file', t('run.file')), option('page', t('run.page'))), field, h('div', {}, go)),
      error ? h('p', { class: 'note bad', role: 'alert' }, t(error === 'url' ? 'run.badUrl' : error === 'browser' ? 'run.noBrowser' : 'run.failed', { why: error })) : null];
  }
  function result(r: Recording): El[] {
    const g = d.graph(), here = Object.entries(r.places).filter(([id]) => g.has(id) && id.includes('#')), n = r.steps.length, s = r.steps[at];
    const range = h('input', { type: 'range', min: '-1', max: String(n - 1), 'aria-label': t('run.steps'), 'aria-valuetext': s ? ms(s.at) : t('run.whole'), oninput: () => (stop(), move(Number(range.value))) });
    range.value = String(at);
    const seen = new Set(r.calls.map((c) => `${c.from}\n${c.to}`)), maybe = g.allEdges().filter((e) => !e.certain), proved = [...new Map(maybe.filter((e) => seen.has(`${e.from}\n${e.to}`)).map((e) => [`${e.from}\n${e.to}`, e])).values()];
    const missed = r.calls.filter((c) => c.from.includes('#') && c.to.includes('#') && g.has(c.from) && g.has(c.to) && !c.to.startsWith(c.from + '.') && !g.uses(c.from).some((e) => e.to === c.to));
    const link = (from: string, to: string): HTMLElement => h('button', { class: 'row', onclick: () => d.findPath(from, to), title: `${from}\n${to}` }, h('b', {}, `${d.title(from)} → ${d.title(to)}`), h('small', {}, to));
    const count = (id: string): string => (r.places[id]!.n === null ? '' : t('run.times', { n: r.places[id]!.n! }));
    const sect = (title: string, size: number, rows: HTMLElement[], note?: string): El[] => (size ? [h('h3', { class: 'sect' }, title, h('span', {}, num(size))), note ? h('p', { class: 'note' }, note) : null, ...d.long(rows, 12)] : []);
    return [
      h('div', { class: 'sum' }, h('strong', {}, r.what), h('span', { class: 'muted' }, `${clock(r.time)} · ${ms(r.ms)} · ${t('run.ran', { n: here.length })}`), code ? h('span', { class: 'bad' }, t('run.code', { n: code })) : null),
      n ? h('div', { class: 'time' }, d.flat(timer ? 'pause' : 'play', t(timer ? 'past.pause' : 'run.play'), play), range) : h('p', { class: 'note' }, t('run.nothing')),
      n ? h('p', { class: 'note' }, s ? t('run.at', { n: at + 1, all: n, at: ms(s.at) }) : t('run.whole')) : null,
      r.cut ? h('p', { class: 'note' }, t('run.cut')) : null,
      ...(s ? sect(t('run.now'), s.ids.filter((id) => g.has(id)).length, s.ids.filter((id) => g.has(id)).map((id) => d.row(id, () => d.goTo(id)))) : []),
      ...sect(t('run.slow'), here.filter(([, p]) => p.ms > 0).length, here.filter(([, p]) => p.ms > 0).sort((a, b) => b[1].ms - a[1].ms).slice(0, 200).map(([id, p]) => d.row(id, () => d.goTo(id), h('span', { class: 'tag' }, `~${ms(p.ms)}`))), t('run.slowNote')),
      ...sect(t('run.often'), here.filter(([, p]) => p.n).length, here.filter(([, p]) => p.n).sort((a, b) => b[1].n! - a[1].n!).slice(0, 200).map(([id]) => d.row(id, () => d.goTo(id), h('span', { class: 'tag' }, count(id))))),
      ...sect(t('run.proved'), proved.length, proved.map((e) => link(e.from, e.to)), t('run.provedNote')),
      ...sect(t('run.missed'), missed.length, missed.map((c) => link(c.from, c.to)), t('run.missedNote')),
    ];
  }
  const view: RunView = {
    render(side) {
      const old = side.contains(document.activeElement) ? document.activeElement as HTMLElement : null, focus = old?.matches('input[type=range]') ? 'input[type=range]' : old?.closest('.time') ? '.time button' : old?.matches('.kinds input') ? '.kinds input:checked' : old?.matches('.recording select') ? '.recording select' : null;
      const keep = side.querySelector('.recording')?.scrollTop ?? 0;
      const box = h('div', { class: 'scroll recording notes' }, h('div', { class: 'bar' }, h('h2', {}, t('run.title'))),
        live ? [h('div', { class: 'sum' }, h('strong', {}, live.what), h('span', { class: 'muted', id: 'runNow' }, t('run.live', { s: Math.round((Date.now() - live.from) / 1000), n: live.seen.size }))), h('div', { class: 'pad' }, h('div', {}, h('button', { class: 'btn main', onclick: () => void d.bridge.invoke('stopRecord') }, t('run.stop'))))] : setup(),
        (live?.out ?? output) ? h('pre', { class: 'out', tabindex: '0', 'aria-label': t('run.output') }, live?.out ?? output) : null,
        !live && rec ? result(rec) : null);
      side.replaceChildren(box);
      box.scrollTop = keep;
      const pre = box.querySelector('pre');
      if (pre) pre.scrollTop = pre.scrollHeight;
      if (focus) side.querySelector<HTMLElement>(focus)?.focus();
    },
    open() {
      if (asked) return;
      asked = true;
      void d.bridge.invoke('query', 'recordings').then((r) => {
        kinds = 'ok' in r ? r.ok.scripts : [];
        pick = Math.max(0, kinds.findIndex((k) => /^(?:dev|start)$/.test(k.name)));
        if ('ok' in r) rec ??= r.ok.last;
        d.again();
      });
    },
    leave: stop,
    reset() {
      stop();
      clearInterval(tickTimer);
      kinds = rec = live = null;
      asked = false;
      error = output = '';
      code = null;
      at = -1;
      pick = 0;
    },
    on(e) {
      if (e.state === 'start') {
        live = { what: e.what, from: Date.now(), seen: new Set(), out: '', trail: [] };
        tickTimer = window.setInterval(d.again, 1000);
      } else if (e.state === 'step' && live) {
        for (const id of e.ids) if (id.includes('#')) live.seen.add(id);
        live.trail = [...live.trail.slice(-3), e.ids];
        return glow(live.trail); // liste saniyede bir yenilenir
      } else if (e.state === 'output' && live) return void (live.out = (live.out + e.text).slice(-20_000));
      else if (e.state === 'done' || e.state === 'failed') {
        clearInterval(tickTimer);
        output = live?.out ?? '';
        live = null;
        at = -1;
        if (e.state === 'failed') error = e.message;
        else {
          rec = e.recording;
          code = e.code;
          all();
          d.say(t('run.ran', { n: Object.keys(rec.places).filter((x) => x.includes('#')).length }));
        }
      }
      d.again();
    },
    busy: () => !!live,
    last: () => rec,
    move,
  };
  return view;
}
