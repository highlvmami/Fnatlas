import { RULES_FILE } from '@fnatlas/core/rules';
import type { Audit, Copy, Score, Unused, Violation } from '@fnatlas/core';
import type { Graph } from '@fnatlas/core/graph';
import { fileOf, nameOf, type Edge } from '@fnatlas/core/model';
import { callable, cycles, isTest } from '@fnatlas/core/reach';
import type { Queries } from '../api.ts';
import { h, icon } from './dom.ts';
import { num, t, type Key } from './i18n.ts';

type El = HTMLElement | null;
export type Scores = Queries['scores']['result'];
interface Deps {
  graph: () => Graph;
  row: (id: string, onclick: () => void, ...extra: El[]) => HTMLElement;
  tag: (certain: boolean) => El;
  long: (items: HTMLElement[], step?: number) => HTMLElement[];
  goTo: (id: string) => void;
  /** Dosyanın o satırındaki en içteki yer. */
  goLine: (file: string, line: number) => void;
  place: (id: string) => string;
  allowed: (certain: boolean) => boolean;
  light: (ids: string[], edges: Edge[]) => void;
  hasTests: () => boolean;
  tested: () => Map<string, boolean>;
  day: (seconds: number) => string;
  again: () => void;
  scores: (run: boolean) => void;
  fixes: () => { n: number; rows: () => HTMLElement[] };
}
export interface HealthState {
  unused: Unused[] | 'error' | null;
  audit: Audit | 'error' | null;
  scores: Scores | 'error' | null;
  scoring: { done: number; total: number } | null;
}
const NS = 'http://www.w3.org/2000/svg';
const pct = (n: number): string => (n * 100).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 });

/** "Sağlık" sekmesi: puan, kurallar ve temizlik önerileri. Başlıklar tek tek açılır. */
export function healthTab(d: Deps): (side: HTMLElement, s: HealthState) => void {
  const open = new Set<string>(['score', 'rules', 'unused']);
  const count = (n: string): HTMLElement => h('span', { class: 'tag' }, n);
  const note = (key: Key, vars = {}): HTMLElement => h('p', { class: 'note' }, t(key, vars));
  const about = (el: HTMLElement, text: string): HTMLElement => ((el.children[1]!.className = 'wrap'), (el.children[1]!.textContent = text), el);

  function chart(list: Scores): Element {
    const W = 280, H = 84, L = 26, R = 30, y = (v: number): number => 8 + (1 - v / 100) * (H - 26), known = list.filter((p) => p.score);
    const x = (p: Scores[number]): number => L + (list.length < 2 ? 0 : (list.indexOf(p) / (list.length - 1)) * (W - L - R));
    const el = (tag: string, a: Record<string, string | number>, text?: string): SVGElement => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); if (text) e.textContent = text; return e; };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': t('score.chart', { from: known[0]!.score!.value, to: known.at(-1)!.score!.value }) });
    for (const v of [0, 50, 100]) svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), el('text', { x: L - 5, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
    svg.append(el('polyline', { points: known.map((p) => `${x(p)},${y(p.score!.value)}`).join(' '), class: 'line' }));
    for (const p of known) {
      const g = el('g', { class: 'dot' });
      g.append(el('title', {}, `${d.day(p.time)} · ${p.score!.value}\n${p.subject}`), el('circle', { cx: x(p), cy: y(p.score!.value), r: 9, class: 'hit' }), el('circle', { cx: x(p), cy: y(p.score!.value), r: 3.5 }));
      svg.append(g);
    }
    const last = known.at(-1)!;
    svg.append(el('text', { x: x(last) + 7, y: y(last.score!.value) + 4, class: 'now' }, String(last.score!.value)), el('text', { x: L, y: H - 3 }, d.day(list[0]!.time)));
    if (list.length > 1) svg.append(el('text', { x: W - R, y: H - 3, 'text-anchor': 'end' }, d.day(list.at(-1)!.time)));
    return svg;
  }
  function score(s: Score | null, st: HealthState): El[] {
    if (!s) return [note('score.none')];
    const list = Array.isArray(st.scores) ? st.scores : [], known = list.filter((p) => p.score).length, left = list.filter((p) => !p.known).length;
    return [
      h('div', { class: 'score' }, h('strong', { class: s.value >= 75 ? 'good' : s.value >= 50 ? 'mid' : 'poor' }, num(s.value)), h('span', { class: 'muted' }, t('score.of'))),
      h('table', { class: 'parts' }, h('tbody', {}, s.parts.map((p) => h('tr', { title: t('score.full', { p: Math.round(p.full * 100), w: p.weight }) }, h('td', {}, t(`score.${p.key}`), h('small', {}, t('score.share', { p: pct(p.share), bad: p.bad, of: p.of }))), h('td', { class: p.lost ? 'lost' : 'muted' }, p.lost ? `−${num(p.lost)}` : '0'), h('td', { class: 'muted' }, `/ ${p.weight}`))))),
      h('details', { class: 'how' }, h('summary', {}, t('score.how')), h('p', {}, t('score.formula')), h('ul', {}, s.parts.map((p) => h('li', {}, t(`score.how.${p.key}`, { p: Math.round(p.full * 100), w: p.weight })))), h('p', {}, t('score.outside'))),
      known ? (chart(list) as unknown as HTMLElement) : null,
      ...(st.scoring ? [h('div', { class: 'run' }, h('progress', { max: st.scoring.total || 1, value: st.scoring.done, 'aria-label': t('score.running') }), h('button', { class: 'btn', onclick: () => d.scores(false) }, t('tests.stop')), h('small', {}, t('score.progress', { done: st.scoring.done, total: st.scoring.total })))]
        : left ? [h('div', { class: 'run' }, h('button', { class: 'btn', onclick: () => d.scores(true) }, icon('history'), t(known ? 'score.more' : 'score.past', { n: left })), h('small', {}, t('score.help')))] : []),
    ];
  }
  const violation = (v: Violation): HTMLElement => {
    const el = d.row(v.from, () => (d.graph().has(v.to) ? d.light([v.from, v.to], d.graph().uses(v.from).filter((e) => e.to === v.to)) : d.goTo(v.from)), d.tag(v.certain));
    return about(el, `→ ${v.to.startsWith('paket:') ? t('rules.pack', { name: v.to.slice(6) }) : `${nameOf(v.to)} (${fileOf(v.to)})`} · ${v.at}:${v.line}`);
  };
  const copyBox = (c: Copy): HTMLElement => h('div', { class: 'copy' }, h('p', {}, t('copies.head', { lines: c.lines, n: c.places.length }), ' ', c.certain ? count(t('copies.same')) : h('span', { class: 'tag maybe' }, t('copies.similar'))), c.places.slice(0, 8).map((p) => h('button', { class: 'row', onclick: () => d.goLine(p.file, p.line), title: p.file }, h('b', {}, `${p.file.split('/').pop()}:${p.line}-${p.endLine}`), h('small', {}, p.file.split('/').slice(0, -1).join('/')))));

  return (side, st) => {
    const g = d.graph(), parts: El[] = [], wait = (): HTMLElement => h('progress', { 'aria-label': t('risk.loading') });
    /** body yalnızca başlık açıkken kurulur. */
    const sect = (id: string, key: Key, n: number | null, body: () => El[]): void => {
      const on = open.has(id);
      parts.push(h('h3', { class: 'sect fold' }, h('button', { 'aria-expanded': String(on), onclick: () => (on ? open.delete(id) : open.add(id), d.again()) }, icon('chevron'), t(key), h('span', {}, n === null ? '' : num(n)))));
      if (on) parts.push(...body());
    };
    const a = st.audit === 'error' ? null : st.audit, late = (body: (a: Audit) => El[]) => (): El[] => (a ? body(a) : [st.audit === 'error' ? note('health.error') : wait()]);
    sect('score', 'score.title', null, late((x) => score(x.score, st)));
    const broken = a?.rules.violations.filter((v) => d.allowed(v.certain)) ?? [];
    sect('rules', 'rules.title', a?.rules.exists ? broken.length : null, late(({ rules }) =>
      !rules.exists ? [note('rules.none', { file: RULES_FILE }), h('details', { class: 'how' }, h('summary', {}, t('rules.sample')), h('pre', { class: 'sample' }, t('rules.json')))]
      : rules.error ? [h('p', { class: 'note bad' }, t('rules.error', { file: RULES_FILE, m: rules.error }))]
      : rules.rules.flatMap((r) => { const own = broken.filter((v) => v.rule === r.name); return [h('p', { class: 'rule' + (own.length ? ' bad' : '') }, r.name, count(own.length ? num(own.length) : t('rules.ok'))), ...d.long(own.map(violation), 10)]; })));
    const u = st.unused;
    sect('unused', 'health.unused', Array.isArray(u) ? u.length : null, () => (u === null ? [wait()] : u === 'error' ? [note('health.error')] : [note(u.length ? 'health.unused.note' : 'health.unused.none'), ...d.long(u.filter((x) => g.has(x.id)).map((x) => about(d.row(x.id, () => d.goTo(x.id), count(t('health.unused.lines', { n: x.lines }))), `${t(`health.why.${x.why}`)} · ${d.place(x.id)}`)), 20)]));
    const same = a?.copies.filter((c) => d.allowed(c.certain)) ?? [];
    sect('copies', 'copies.title', a ? same.length : null, late(() => [note(same.length ? 'copies.note' : 'copies.none'), ...d.long(same.map(copyBox), 10)]));
    const loops = cycles(g);
    sect('cycles', 'health.cycles', loops.length, () => [loops.length ? null : note('health.cycles.none'), ...d.long(loops.map((c) => {
      const el = h('button', { class: 'row', onclick: () => d.light(c.loop, c.loop.flatMap((f, i) => g.uses(f).filter((e) => e.kind === 'import' && e.to === c.loop[(i + 1) % c.loop.length]))) }, h('b', {}, c.loop.map(nameOf).join(' → ')), h('small', {}, t('health.cycles.n', { n: c.files.length })));
      el.title = c.loop.join('\n');
      return el;
    }), 20)]);
    const heavy = [...g.symbols.values()].filter((s) => (s.complexity ?? 0) >= 10).sort((x, y) => y.complexity! - x.complexity!);
    sect('complex', 'health.complex', heavy.length, () => [note('health.complex.note'), ...d.long(heavy.map((s) => d.row(s.id, () => d.goTo(s.id), count(num(s.complexity!)))), 10)]);
    if (!d.hasTests()) sect('untested', 'health.untested', null, () => [note('health.untested.noTests')]);
    else {
      const bare = [...g.symbols.values()].filter((s) => callable(s) && !isTest(s.file) && !d.tested().has(s.id)).sort((x, y) => (y.complexity ?? 0) - (x.complexity ?? 0));
      sect('untested', 'health.untested', bare.length, () => [note(bare.length ? 'health.untested.note' : 'health.untested.none'), ...d.long(bare.map((s) => d.row(s.id, () => d.goTo(s.id), count(t('panel.complexity', { n: s.complexity ?? 1 })))), 10)]);
    }
    if (!a || a.packs.packs.length || a.packs.missing.length) {
      const packs = a?.packs.packs ?? [], idle = packs.filter((p) => p.state === 'unused');
      const pack = (name: string, users: string[], file: string, extra: El): HTMLElement => h('button', { class: 'row', title: [file, ...users].join('\n'), onclick: () => (users.length ? d.light(users, []) : d.goTo(file)) }, h('b', {}, name), h('small', {}, users.length ? t('packs.users', { n: users.length }) : file), extra);
      sect('packs', 'packs.title', a ? packs.length : null, late(({ packs: { missing } }) => [
        ...(idle.length ? [h('p', { class: 'rule' }, t('packs.unused'), h('span', { class: 'tag maybe' }, t('legend.possible'))), note('packs.unused.note'), ...idle.map((p) => pack(p.name, [], p.file, null))] : []),
        ...(missing.length ? [h('p', { class: 'rule bad' }, t('packs.missing')), ...missing.map((p) => pack(p.name, p.users, '', null))] : []),
        packs.length > idle.length ? h('p', { class: 'rule' }, t('packs.used')) : null,
        ...d.long(packs.filter((p) => p.state !== 'unused').sort((x, y) => y.users.length - x.users.length).map((p) => pack(p.name, p.users, p.file, p.state === 'mentioned' ? count(t('packs.mentioned')) : null)), 15),
      ]));
    }
    sect('todos', 'todos.title', a?.todos.length ?? null, late(({ todos }) => (todos.length ? d.long(todos.map((x) => h('button', { class: 'row', title: `${x.file}:${x.line}`, onclick: () => d.goLine(x.file, x.line) }, h('b', { class: 'plain' }, x.text || x.tag), h('small', {}, `${x.file}:${x.line}`), count(x.tag))), 15) : [note('todos.none')])));
    const f = d.fixes();
    if (f.n) sect('fixes', 'fix.list', f.n, () => [note('fix.note'), ...f.rows()]);
    side.replaceChildren(h('div', { class: 'scroll' }, parts));
  };
}
