import { Graph } from '@fnatlas/core/graph';
import type { Audit, CoverageReport, Revision, Risk, Unused, Violation } from '@fnatlas/core';
import { covered } from '@fnatlas/core/lcov';
import { fileOf, nameOf, type Broken, type Edge, type Fix, type Impact, type ImpactItem, type PathStep } from '@fnatlas/core/model';
import { affectedTests, callable, cycles, isTest, testedBy } from '@fnatlas/core/reach';
import { trace, type Frame } from '@fnatlas/core/trace';
import { CHOICES, type AppEvent, type Bridge, type Kept, type Layer, type Recent, type Settings, type UpdateState } from '../api.ts';
import { drop, type Drop } from '@fnatlas/core/drop';
import { compareView, type CompareView } from './compare.ts';
import { $, h, icon } from './dom.ts';
import { codeLines } from './highlight.ts';
import { clock, num, setLang, t, type Key, type Lang } from './i18n.ts';
import { painter } from './layers.ts';
import { logo } from './logo.ts';
import { MapView } from './map.ts';
import { flowTab, type FlowTab } from './flow.ts';
import type { Tint } from './gl.ts';
import { healthTab, type HealthState } from './health.ts';
import type { Box } from './layout.ts';
import { cleanBook, notesTab, type Notes } from './notes.ts';
import { pastTab, revisions, type PastTab } from './past.ts';
import { runView, type RunView } from './run.ts';
import { search } from './search.ts';
import { openShare, sharedPage, type ShareDeps } from './share.ts';
import { EDITORS, openSettings as settingsDialog } from './settings.ts';

const bridge = (window as unknown as { fnatlas: Bridge }).fnatlas;
// Arayüz kurulmadan gelen olaylar bekletilir.
const early: AppEvent[] = [];
let ready = false;
bridge.on((e) => (ready ? onEvent(e) : early.push(e)));
const start = await bridge.invoke('init');
const langOf = (s: Settings): Lang => (s.language !== 'system' ? s.language : start.locale.toLowerCase().startsWith('tr') ? 'tr' : 'en');
setLang(langOf(start.settings));

let graph = new Graph();
let settings = start.settings;
let update: UpdateState = start.update;
let repo: { path: string; name: string; dirs: string[] } | null = null;
let impacts: Impact[] = [];
/** Haritada yanan sonuç: gerçek bir kayıt ya da "değişse ne etkilenir?" denemesi. */
let shown: { /** Kontrol listesinin anahtarı. */ key: string; impact: Impact | null; title: string; items: ImpactItem[]; removed: string[]; broken: Broken[]; /** "Silsem ne olur?" denemesi. */ drop?: Drop } | null = null;
let selected: string | null = null;
let pathFrom: string | null = null;
/** Yol değil, elle bağlantı eklemek için hedef seçiliyor. */
let linking = false;
let fixes: Fix[] = [];
let checks: Kept['checks'] = {};
/** Seçilenin kaç adım çevresi belirgin kalsın? 0: kapalı. */
let focusDepth = 0;
const sources = new Map<string, string | null>();

const map = new MapView($('map'), $('over'), () => pastGraph ?? graph);
const cover = $('cover'), panel = $('panel'), left = $('impact');

// ---- ortak parçalar ----
const kindOf = (id: string): string => t(`kind.${graph.symbols.get(id)?.kind ?? (id === '' || id.endsWith('/') ? 'folder' : 'file')}` as Key);
const title = (id: string): string => (id.endsWith('/') ? id : nameOf(id));
const place = (id: string): string => {
  const s = graph.symbols.get(id);
  return s ? `${s.file}:${s.line}` : (id.includes('#') ? fileOf(id) : id.split('/').slice(0, -1).join('/')) || kindOf(id);
};
const tag = (certain: boolean): HTMLElement | null => (certain ? null : h('span', { class: 'tag maybe' }, t('legend.possible')));
const row = (id: string, onclick: () => void, ...extra: (HTMLElement | null)[]): HTMLElement => h('button', { class: 'row', onclick, title: `${title(id)}\n${place(id)}` }, h('b', {}, title(id)), h('small', {}, place(id)), ...extra);
const flat = (name: Parameters<typeof icon>[0], label: string, onclick: () => void, extra: Record<string, unknown> = {}): HTMLButtonElement => h('button', { class: 'flat', title: label, 'aria-label': label, onclick, ...extra }, icon(name));
const say = (text: string): void => void ($('live').textContent = text);
async function source(file: string): Promise<string | null> {
  if (!sources.has(file)) sources.set(file, await bridge.invoke('source', file));
  return sources.get(file)!;
}
let hintTimer = 0;
function hint(text: string | null, ms = 0): void {
  const el = $('hint');
  clearTimeout(hintTimer);
  el.hidden = !text;
  el.textContent = text ?? '';
  if (text && ms) hintTimer = window.setTimeout(() => (el.hidden = true), ms);
}

// ---- üst çubuk ----
const input = h('input', { type: 'text', placeholder: t('search.placeholder'), role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'results', 'aria-autocomplete': 'list', 'aria-label': t('search.placeholder'), spellcheck: false });
const results = h('div', { class: 'menu', id: 'results', role: 'listbox', hidden: true });
const find = h('div', { class: 'find' }, icon('search'), input, h('kbd', {}, 'Ctrl K'), results);
const repoButton = h('button', { id: 'repo', 'aria-haspopup': 'menu', title: t('repo.menu'), onclick: () => void toggleRepoMenu() }, h('span'), icon('chevron'));
const repoMenu = h('div', { class: 'menu', id: 'repoMenu', hidden: true });
const updateSlot = h('span');
const impactButton = flat('history', t('top.side'), () => showLeft(left.hidden === true), { 'aria-pressed': 'true' });
function showLeft(on: boolean): void {
  left.hidden = !on;
  impactButton.setAttribute('aria-pressed', String(on));
}
const miniButton = flat('mini', t('top.mini'), () => void bridge.invoke('mini'), { 'aria-pressed': 'false' });
$('top').append(h('div', { class: 'brand' }, logo(), repoButton, repoMenu), find, h('div', { class: 'right' }, updateSlot, flat('bug', t('trace.open'), () => openTrace()), flat('record', t('run.title'), () => openTab('run')), flat('note', t('notes.title'), () => openTab('notes')), flat('share', t('share.title'), () => graph.results.size && openShare(sharing())), miniButton, impactButton, flat('gear', t('top.settings'), () => openSettings())));
const arrangeButton = flat('move', t('arrange.title'), () => arrange(!map.arranging), { 'aria-pressed': 'false' });
$('tools').append(arrangeButton, flat('plus', t('map.zoomIn'), () => map.zoom(1.4)), flat('minus', t('map.zoomOut'), () => map.zoom(1 / 1.4)), flat('fit', t('map.fit'), () => map.fit()));
$('over').setAttribute('aria-label', t('map.label'));

let hits: string[] = [], cursor = 0;
function showResults(): void {
  const q = input.value.trim();
  hits = q ? search(graph, q) : [];
  cursor = 0;
  results.replaceChildren(
    ...(q && !hits.length ? [h('div', { class: 'opt muted' }, t('search.none', { q }))] : []),
    ...hits.map((id, i) =>
      h('div', { class: 'opt', role: 'option', id: 'hit' + i, 'aria-selected': String(i === 0), title: id, onpointerdown: (e: Event) => (e.preventDefault(), choose(i)) }, h('b', {}, title(id)), h('span', { class: 'tag' }, kindOf(id)), h('small', {}, '\u200e' + place(id))),
    ),
  );
  results.hidden = !q;
  input.setAttribute('aria-expanded', String(!results.hidden));
  mark();
}
function mark(): void {
  [...results.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === cursor)));
  if (hits.length) {
    input.setAttribute('aria-activedescendant', 'hit' + cursor);
    results.children[cursor]?.scrollIntoView({ block: 'nearest' });
  } else input.removeAttribute('aria-activedescendant');
}
function closeResults(): void {
  results.hidden = true;
  input.setAttribute('aria-expanded', 'false');
}
function choose(i: number): void {
  const id = hits[i];
  if (!id) return;
  input.value = '';
  closeResults();
  $('over').focus({ preventScroll: true });
  if (pathFrom) return picked(pathFrom, id);
  select(id);
  map.flyTo(id);
}
input.addEventListener('input', showResults);
input.addEventListener('focus', () => input.value && showResults());
input.addEventListener('blur', closeResults);
input.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (hits.length) cursor = (cursor + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
    mark();
  } else if (e.key === 'Enter') choose(cursor);
  else if (e.key === 'Escape' && input.value) {
    e.stopPropagation();
    input.value = '';
    closeResults();
  }
});

async function toggleRepoMenu(): Promise<void> {
  if (!repoMenu.hidden) return void (repoMenu.hidden = true);
  const recents = (await bridge.invoke('recents')).filter((r) => r.path !== repo?.path);
  const close = (f: () => void) => () => ((repoMenu.hidden = true), f());
  repoMenu.replaceChildren(
    h('button', { class: 'opt', onclick: close(() => void bridge.invoke('pickFolder')) }, t('repo.openOther')),
    ...(repo && opened ? [h('button', { class: 'opt', onclick: close(() => void bridge.invoke('addRepo')) }, t('repo.add'))] : []),
    ...(repo && repo.dirs.length > 1 ? [h('hr'), ...repo.dirs.map((d) => { const n = d.split(/[\\/]/).pop()!; return h('button', { class: 'opt', title: d, onclick: close(() => void bridge.invoke('dropRepo', d)) }, h('span', {}, t('repo.drop', { name: n })), h('small', {}, '\u200e' + d)); })] : []),
    ...(recents.length ? [h('hr')] : []),
    ...recents.map((r) => h('button', { class: 'opt', title: r.path, onclick: close(() => void bridge.invoke('openRecent', r.path)) }, h('span', {}, r.name), h('small', {}, '\u200e' + r.path))),
  );
  repoMenu.hidden = false;
  repoMenu.querySelector('button')?.focus();
}
document.addEventListener('pointerdown', (e) => {
  if (!repoMenu.hidden && !repoMenu.contains(e.target as Node) && !repoButton.contains(e.target as Node)) repoMenu.hidden = true;
});

// ---- elle yerleştirme ----
const arrangeBar = h('div', { id: 'arrange', hidden: true });
$('stage').append(arrangeBar);
let undo: Record<string, [number, number]>[] = [];
function arrange(on: boolean): void {
  if (on && (!graph.results.size || past.active())) return;
  map.arranging = on;
  if (!on) undo = [];
  arrangeButton.setAttribute('aria-pressed', String(on));
  arrangeBar.hidden = !on;
  arrangeBar.replaceChildren(h('span', {}, t('arrange.help')),
    h('button', { class: 'btn', disabled: !undo.length, onclick: unmove }, t('arrange.undo')),
    h('button', { class: 'btn', disabled: !Object.keys(map.moves).length, onclick: () => moveTo({}) }, t('arrange.reset')),
    h('button', { class: 'btn main', onclick: () => arrange(false) }, t('arrange.done')));
}
function setMoves(next: Record<string, [number, number]>): void {
  map.moves = next;
  if (!graph.results.size) return;
  map.rebuild(true);
  if (selected && focusDepth) map.setFocus(around(selected).ids);
  keep();
}
function moveTo(next: Record<string, [number, number]>): void {
  undo = [...undo.slice(-50), map.moves as Record<string, [number, number]>];
  setMoves(next);
  arrange(true);
}
function unmove(): void {
  const last = undo.pop();
  if (last) (setMoves(last), arrange(true));
}
map.onMove = (b, to) => moveTo({ ...(map.moves as Record<string, [number, number]>), [b.id]: to });

// ---- seçim ve yan panel ----
/** Yerin kendisi ve içindekiler. */
function ownOf(id: string): Set<string> {
  const own = new Set<string>([id]);
  if (id.endsWith('/')) for (const r of graph.results.values()) if (r.file.path.startsWith(id)) own.add(r.file.path);
  for (const f of [...own]) for (const s of graph.results.get(f)?.symbols ?? []) own.add(s.id);
  const queue = [...own];
  for (let i = 0; i < queue.length; i++) for (const c of graph.childrenOf(queue[i]!)) if (!own.has(c)) (own.add(c), queue.push(c));
  return own;
}
function linksOf(id: string): { by: Edge[]; uses: Edge[] } {
  // Dosya ve sınıfta, içindekilerin dışarıyla bağları gösterilir.
  const own = ownOf(id);
  const gather = (get: (x: string) => readonly Edge[], far: (e: Edge) => string): Edge[] => {
    const best = new Map<string, Edge>();
    for (const x of own)
      for (const e of get(x)) {
        const o = far(e);
        if (own.has(o) || (!settings.possible && !e.certain)) continue;
        const have = best.get(o);
        if (!have || (e.certain && !have.certain)) best.set(o, e);
      }
    return [...best.values()].sort((a, b) => Number(b.certain) - Number(a.certain) || (far(a) < far(b) ? -1 : 1));
  };
  return { by: gather((x) => graph.usedBy(x), (e) => e.from), uses: gather((x) => graph.uses(x), (e) => e.to) };
}

/** Seçilenin focusDepth adım çevresi ve bu çevrenin kendi içindeki bağlantılar. */
function around(id: string): { ids: Set<string>; edges: Edge[] } {
  const ids = ownOf(id), whole = !id.includes('#');
  const ok = (e: Edge): boolean => (settings.possible || e.certain) && (whole || e.kind !== 'import');
  let ring = [...ids];
  for (let i = 0; i < focusDepth; i++) {
    const next: string[] = [];
    const add = (x: string): void => void (!ids.has(x) && (ids.add(x), next.push(x)));
    for (const x of ring) {
      for (const e of graph.uses(x)) if (ok(e)) add(e.to);
      for (const e of graph.usedBy(x)) if (ok(e)) add(e.from);
    }
    ring = next;
  }
  return { ids, edges: [...ids].flatMap((x) => graph.uses(x).filter((e) => ok(e) && ids.has(e.to))) };
}
function setFocus(depth: number): void {
  focusDepth = depth;
  if (!selected) return;
  const id = selected;
  select(id, false);
  if (depth) map.reveal([...around(id).ids]);
}

// Seçim geçmişi: Alt ve sol ok ile geri dönülür.
let trail: string[] = [], at = -1;
function travel(by: number): void {
  for (let i = at + by; i >= 0 && i < trail.length; i += by)
    if (graph.has(trail[i]!) || map.layout.byId.has(trail[i]!)) {
      at = i;
      return goTo(trail[i]!, false);
    }
}
function select(id: string | null, keep = true): void {
  if (id !== null) past?.leave(); // seçim hep bugünkü koddadır
  flow?.closed();
  selected = id !== null && (graph.has(id) || map.layout.byId.has(id)) ? id : null;
  if (selected && keep && trail[at] !== selected) (trail = [...trail.slice(Math.max(0, at - 99), at + 1), selected]), (at = trail.length - 1);
  if (!selected) {
    panel.hidden = true;
    map.setFocus(null);
    map.select(null, { type: 'none' });
    return;
  }
  const { by, uses } = linksOf(selected);
  const near = focusDepth ? around(selected) : null;
  map.setFocus(near?.ids ?? null);
  map.select(selected, { type: 'links', edges: near?.edges ?? [...by, ...uses] });
  void renderPanel(selected, by, uses);
  if ((tab === 'notes' || (tab === 'run' && !runs.busy())) && !document.activeElement?.closest('.notes textarea, .notes input')) renderLeft();
}
function goTo(id: string, keep = true): void {
  select(id, keep);
  map.flyTo(id);
}

// ---- elle bağlantı düzeltme ----
function setFixes(next: Fix[]): void {
  fixes = next;
  graph.fix(fixes);
  void bridge.invoke('setFixes', fixes);
  testedCache = null;
  // Yol paneli eski bağlantılarla çizilmişti; seçilene dönülür.
  if (selected) select(selected, false);
  renderStatus();
  map.refresh();
  if (layer !== 'none') paintLayer();
  if (tab === 'risk') void loadRisk(false);
  else if (tab === 'health') void loadHealth();
}
const dropFix = (from: string, to: string): void => setFixes(fixes.filter((f) => f.from !== from || f.to !== to));
function hideLink(e: Edge): void {
  setFixes([...fixes.filter((f) => f.from !== e.from || f.to !== e.to), { from: e.from, to: e.to, do: 'hide' }]);
  hint(t('fix.hiddenNow'), 5000);
}
function addLink(from: string, to: string): void {
  stopPath();
  if (from === to) return hint(t('fix.same'), 4000);
  const hidden = fixes.some((f) => f.do === 'hide' && f.from === from && f.to === to);
  if (!hidden && graph.uses(from).some((e) => e.to === to)) return hint(t('fix.exists'), 4000);
  // Gizlenmiş gerçek bağlantı yeniden ekleniyorsa yalnızca gizleme kalkar.
  setFixes([...fixes.filter((f) => f.from !== from || f.to !== to), ...(hidden ? [] : [{ from, to, do: 'add' as const }])]);
  goTo(from);
}
const picked = (from: string, to: string): void => (linking ? addLink(from, to) : findPath(from, to));
function fixRow(f: Fix): HTMLElement {
  const el = h('div', { class: 'item' }, row(f.from, () => goTo(graph.has(f.from) ? f.from : fileOf(f.from)), h('span', { class: 'tag' }, t(f.do === 'add' ? 'fix.added' : 'fix.hidden'))));
  const small = el.querySelector('small')!;
  small.textContent = `→ ${title(f.to)}${graph.has(f.from) && graph.has(f.to) ? '' : ` · ${t('fix.waiting')}`}`;
  const undo = flat('close', t(f.do === 'add' ? 'fix.remove' : 'fix.restore'), () => dropFix(f.from, f.to));
  undo.classList.add('why');
  el.append(undo);
  return el;
}

function why(e: Edge): HTMLElement {
  if (e.reason === 'manual') return h('div', { class: 'proof' }, h('p', {}, t('why.manual')), h('button', { class: 'text', onclick: () => dropFix(e.from, e.to) }, t('fix.remove')));
  const file = e.at ?? fileOf(e.from);
  const key = (e.reason === 'resolved' || e.reason === 'script-tag' ? `why.${e.reason}.${e.kind}` : `why.${e.reason}`) as Key;
  const pre = h('pre', {}, h('code', {}, '…'));
  void source(file).then((s) => pre.replaceChildren(...(s === null ? [h('code', {}, t('panel.noSource'))] : codeLines(s, e.line - 1, e.line, false, file).map((l) => (l.firstChild?.nodeType === Node.TEXT_NODE && (l.firstChild.textContent = l.firstChild.textContent!.trimStart()), l)))));
  return h('div', { class: 'proof' }, h('p', {}, t(key)), pre, h('button', { class: 'text', onclick: () => void openEditor(file, e.line) }, t('why.at', { file, line: e.line })), e.count > 1 && h('p', { class: 'muted' }, t('why.count', { n: e.count })), h('p', {}, h('button', { class: 'text', onclick: () => hideLink(e) }, t('fix.hide'))));
}
function linkItem(e: Edge, id: string): HTMLElement {
  const box = h('div', { class: 'item' }, row(id, () => goTo(id), e.reason === 'manual' ? h('span', { class: 'tag manual' }, t('fix.tag')) : tag(e.certain)));
  const b = flat('chevron', t('why.button'), () => {
    const open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(open));
    if (open) box.append(why(e));
    else box.querySelector('.proof')?.remove();
  }, { 'aria-expanded': 'false' });
  b.classList.add('why');
  box.append(b);
  return box;
}
/** Uzun listeler parça parça açılır. */
function long(items: HTMLElement[], step = 60): HTMLElement[] {
  if (items.length <= step) return items;
  const more = h('button', { class: 'text', onclick: () => more.replaceWith(...long(items.slice(step), step * 4)) }, t('impact.more', { n: items.length - step }));
  return [...items.slice(0, step), h('div', { class: 'note' }, more)];
}
async function openEditor(file: string, line: number): Promise<void> {
  if (!(await bridge.invoke('openInEditor', file, line))) hint(t('panel.noEditor', { editor: EDITORS[settings.editor] }), 5000);
}

let testedCache: Map<string, boolean> | null = null;
const tested = (): Map<string, boolean> => (testedCache ??= testedBy(graph));
const hasTests = (): boolean => [...graph.results.keys()].some(isTest);
/** Fonksiyonun karmaşıklığı ve testten ulaşılıp ulaşılmadığı. */
function facts(id: string): HTMLElement | null {
  const s = graph.symbols.get(id);
  if (!callable(s)) return null;
  const parts = [t('panel.complexity', { n: s!.complexity ?? 1 })];
  if (!isTest(s!.file) && hasTests()) parts.push(t(!tested().has(id) ? 'panel.untested' : tested().get(id) ? 'panel.tested' : 'panel.maybeTested'));
  const ran = layer === 'coverage' && covered(report?.files[s!.file], s!.line, s!.endLine);
  if (typeof ran === 'number') parts.push(t('panel.covered', { p: Math.round(ran * 100) }));
  return h('p', { class: 'facts' }, parts.join(' · '));
}

let panelRun = 0;
async function renderPanel(id: string, by: Edge[], uses: Edge[]): Promise<void> {
  const run = ++panelRun;
  const s = graph.symbols.get(id), file = id.endsWith('/') ? null : fileOf(id), info = file ? graph.results.get(file)?.file : null;
  const sect = (key: Key, list: Edge[], far: (e: Edge) => string, none: Key, cls: string): HTMLElement[] => [
    h('h3', { class: 'sect' }, h('i', { class: cls }), t(key), h('span', {}, num(list.length))),
    ...(list.length ? long(list.map((e) => linkItem(e, far(e)))) : [h('p', { class: 'note' }, t(none))]),
  ];
  const code = h('div'), older = h('div', { id: 'evolution' }), partners = h('div', { id: 'partners' }), own = ownOf(id), hidden = fixes.filter((f) => f.do === 'hide' && (own.has(f.from) || own.has(f.to)));
  const depth = h('select', { 'aria-label': t('focus.label'), onchange: () => setFocus(Number(depth.value)) }, [0, 1, 2, 3].map((n) => h('option', { value: String(n), selected: n === focusDepth }, t(`focus.${n}` as Key))));
  const note = notes.box(id);
  const body = h('div', { class: 'scroll' },
    note,
    info && !info.analyzed ? h('p', { class: 'note' }, t('panel.notAnalyzed')) : [...sect('panel.usedBy', by, (e) => e.from, 'panel.noUsedBy', 'by'), ...sect('panel.uses', uses, (e) => e.to, 'panel.noUses', '')],
    ...(hidden.length ? [h('h3', { class: 'sect' }, t('fix.hiddenList'), h('span', {}, num(hidden.length))), ...long(hidden.map(fixRow), 10)] : []),
    !s && info && info.unresolved > 0 && h('p', { class: 'note' }, t('panel.unresolved', { n: info.unresolved })),
    partners,
    older,
    code,
  );
  panel.replaceChildren(
    h('div', { class: 'head' },
      h('div', { class: 'line' }, h('h2', {}, title(id)), flat('close', t('panel.close'), () => select(null))),
      h('p', {}, `${kindOf(id)} · ${s ? `${s.file}:${s.line}` : (file ?? id)}${s ? ` · ${t('panel.lines', { n: s.endLine - s.line + 1 })}` : info ? ` · ${t('panel.lines', { n: info.lines })}` : ''}`),
      facts(id),
      h('div', { class: 'acts' },
        file && h('button', { class: 'btn', onclick: () => void openEditor(file, s?.line ?? 1) }, icon('external'), t('panel.open', { editor: EDITORS[settings.editor] })),
        file && info?.analyzed && h('button', { class: 'btn', onclick: () => whatIf(id) }, icon('spark'), t('panel.whatIf')),
        (!file || info?.analyzed) && h('button', { class: 'btn', onclick: () => tryDrop(id) }, icon('minus'), t('panel.drop')),
        file && info?.analyzed && h('button', { class: 'btn', onclick: () => startPath(id) }, icon('route'), t('panel.path')),
        s && !s.parent && flow.routeOf(id) && h('button', { class: 'btn', onclick: () => flow.showRoute(flow.routeOf(id)!) }, icon('route'), t('flow.route')),
        file && info?.analyzed && h('button', { class: 'btn', onclick: () => startLink(id) }, icon('link'), t('fix.add')),
        s && h('button', { class: 'btn', onclick: () => void showEvolution(id) }, icon('history'), t('evo.button')),
        h('button', { class: 'btn', onclick: () => ((note.hidden = false), body.scrollTo(0, 0), note.querySelector('textarea')!.focus()) }, icon('note'), t('notes.button')),
        h('label', { class: 'btn pick' }, t('focus.label'), depth),
      ),
    ),
    body,
  );
  panel.hidden = false;
  if (!file) return;
  if (!s) renderPartners();
  else if (evolving.has(id)) void showEvolution(id);
  const text = await source(file);
  if (run !== panelRun) return;
  code.append(h('h3', { class: 'sect' }, t('panel.code')));
  if (text === null) return void code.append(h('p', { class: 'note' }, t('panel.noSource')));
  const from = s ? Math.max(0, s.line - 4) : 0, to = s ? s.endLine + 3 : 4000;
  const lines = codeLines(text, from, Math.min(to, from + 4000), !/\.(?:[cm]?[jt]sx?|vue|svelte|py|go|cs|json|css|scss|html?)$/i.test(file), file);
  code.append(h('div', { class: 'code' }, lines.map((l, i) => h('div', { 'data-n': from + i + 1, class: s && from + i + 1 >= s.line && from + i + 1 <= s.endLine ? 'in' : '' }, l))));
}

// ---- iki yer arasındaki yol ----
function startLink(id: string): void {
  startPath(id);
  linking = true;
  input.placeholder = t('fix.placeholder', { name: title(id) });
  hint(t('fix.pick', { name: title(id) }));
}
function startPath(id: string): void {
  pathFrom = id;
  linking = false;
  find.classList.add('pick');
  input.placeholder = t('search.pathPlaceholder');
  hint(t('path.pick'));
  input.focus();
}
function stopPath(): void {
  pathFrom = null;
  linking = false;
  find.classList.remove('pick');
  input.placeholder = t('search.placeholder');
  hint(null);
}
function findPath(from: string, to: string): void {
  stopPath();
  let steps = graph.path(from, to);
  const reverse = !steps && (steps = graph.path(to, from)) !== null;
  showPath(from, to, steps, reverse);
}
function showPath(from: string, to: string, steps: PathStep[] | null, reverse: boolean): void {
  panelRun++;
  const edges = steps?.flatMap((s) => (s.edge ? [s.edge] : [])) ?? [];
  const certain = edges.every((e) => e.certain);
  panel.replaceChildren(
    h('div', { class: 'head' },
      h('div', { class: 'line' }, h('h2', {}, t('path.title', { from: title(from), to: title(to) })), flat('close', t('panel.close'), () => select(null))),
      h('p', {}, !steps ? t('path.none') : `${reverse ? t('path.reverse', { from: title(to), to: title(from) }) + ' ' : ''}${t(certain ? 'path.certain' : 'path.possible')}`),
    ),
    h('div', { class: 'scroll' }, (steps ?? []).map((s) => h('div', { class: 'step' }, s.edge ? linkItem(s.edge, s.id) : row(s.id, () => goTo(s.id))))),
  );
  panel.hidden = false;
  selected = from;
  const ids = steps?.map((s) => s.id) ?? [from, to];
  map.setFocus(null);
  map.select(from, { type: 'path', ids, edges });
  map.reveal(ids);
}

// ---- etki ----
const allowed = (i: ImpactItem): boolean => (settings.possible || i.certain) && (!settings.depth || i.depth <= settings.depth);
function show(next: typeof shown, animate: boolean): void {
  if (!next && shown && tab === 'impact' && opened) void loadDirty(); // liste yeniden görünecek
  shown = next;
  if (next) traceOpen = false;
  map.light(next?.items.filter(allowed) ?? [], animate);
  renderLeft();
}
function showImpact(i: Impact, animate: boolean): void {
  show({ key: 'i:' + i.id, impact: i, title: i.files.map((f) => nameOf(f)).slice(0, 3).join(', ') + (i.files.length > 3 ? ` +${i.files.length - 3}` : ''), items: i.items, removed: i.changed.filter((c) => c.change === 'removed').map((c) => c.id), broken: i.broken ?? [] }, animate);
}
function whatIf(id: string): void {
  const seeds = id.includes('#') ? [id] : [id, ...(graph.results.get(id)?.symbols.map((s) => s.id) ?? [])];
  const items = graph.impact(seeds);
  showLeft(true);
  tab = 'impact';
  map.setFocus(null);
  show({ key: 'w:' + id, impact: null, title: t('impact.whatIf', { name: title(id) }), items, removed: [], broken: [] }, true);
  map.select(id, { type: 'none' });
  map.reveal(items.filter(allowed).map((i) => i.id));
}
function tryDrop(id: string): void {
  const d = drop(graph, id);
  showLeft(true);
  tab = 'impact';
  map.setFocus(null);
  // Silinenin adı satırda görünür; yer, kullanan tarafta kalır.
  const broken = d.uses.map((u): Broken => ({ id: u.id, line: u.line, target: u.target, reason: 'removed', certain: u.certain }));
  show({ key: 'd:' + id, impact: null, title: t('drop.title', { name: title(id) }), items: d.items, removed: [], broken, drop: d }, true);
  map.select(id, { type: 'none' });
  map.reveal(d.items.filter(allowed).map((i) => i.id));
}
const summary = (i: Impact): string => {
  const n = i.items.filter((x) => x.depth > 0).length;
  return (n ? t('impact.summary', { changed: i.changed.length, n }) : t('impact.none')) + (i.broken?.length ? ` · ${t('broken.count', { n: i.broken.length })}` : '');
};
const heading = (label: string, cls: string, n: number): HTMLElement => h('div', { class: 'group' }, h('i', { class: 'dot ' + cls }), label, h('span', {}, num(n)));
function brokenRows(list: Broken[], label: Key = 'impact.broken'): HTMLElement[] {
  const seen = list.filter((b) => settings.possible || b.certain);
  if (!seen.length) return [];
  return [heading(t(label), 'bad', seen.length), ...long(seen.map((b) => {
    const el = row(b.id, () => goTo(b.id), tag(b.certain));
    const [, small] = el.children;
    small!.textContent = `${t(`broken.${b.reason}`, { target: nameOf(b.target), given: b.given ?? 0, min: b.params?.min ?? 0, max: b.params?.max ?? 0, what: b.what ?? '' })} (${fileOf(b.id)}:${b.line})`;
    small!.className = 'wrap';
    return el;
  }), 20)];
}

// ---- kontrol listesi ----
/** Kayda götüren değişikliğin o anki hâli; commit riskinde o yer yeniden değişince işaret düşer. */
function signature(items: ImpactItem[]): (i: ImpactItem) => string {
  const by = new Map(items.map((i) => [i.id, i]));
  return (i) => {
    let cur = i;
    for (let n = 0; cur.depth > 0 && cur.via && n < 1000; n++) cur = by.get(cur.via) ?? { ...cur, id: cur.via, depth: 0 };
    return `${cur.id}@${graph.symbols.get(cur.id)?.hash ?? graph.results.get(cur.id)?.bodyHash ?? ''}`;
  };
}
function checklist(key: string, all: ImpactItem[]): { bar: HTMLElement | null; row: (i: ImpactItem, ...extra: (HTMLElement | null)[]) => HTMLElement } {
  const items = all.filter((i) => i.depth > 0 && allowed(i)), sig = key.startsWith('r:') ? signature(all) : () => '1';
  const done = (i: ImpactItem): boolean => checks[key]?.[i.id] === sig(i);
  const label = h('span'), meter = h('progress', { max: items.length || 1 });
  const count = (): void => {
    const n = items.filter(done).length;
    meter.value = n;
    label.textContent = t(n === items.length ? 'check.all' : 'check.some', { n, all: items.length });
  };
  count();
  return {
    bar: items.length ? h('div', { class: 'checked' }, label, meter) : null,
    row: (i, ...extra) => {
      const box = h('input', { type: 'checkbox', checked: done(i), 'aria-label': t('check.label', { name: title(i.id) }), onchange: () => {
        const list = { ...checks[key] };
        if (box.checked) list[i.id] = sig(i);
        else delete list[i.id];
        // En son dokunulan liste sonda durur; eskiler sınır aşılınca düşer.
        const { [key]: _old, ...rest } = checks;
        checks = Object.fromEntries([...Object.entries(rest), [key, list] as const].filter(([, l]) => Object.keys(l).length).slice(-60));
        el.classList.toggle('done', box.checked);
        count();
      } });
      const el = h('div', { class: 'check' + (done(i) ? ' done' : '') }, box, row(i.id, () => goTo(i.id), ...extra));
      return el;
    },
  };
}

// ---- hatadan haritaya ----
let traceOpen = false, traceText = '', frames: Frame[] = [];
function openTrace(text?: string): void {
  if (!graph.results.size) return;
  showLeft(true);
  tab = 'impact';
  traceOpen = true;
  if (text !== undefined) traceText = text;
  readTrace();
  const area = side.querySelector('textarea');
  area?.setSelectionRange(0, 0);
  area?.focus();
}
function readTrace(): void {
  frames = traceText.trim() ? trace(graph, traceText, repo?.path) : [];
  select(null);
  shown = null;
  // Sıra, hatanın çıktığı yerden onu çağıranlara doğrudur.
  const ids = [...new Set(frames.flatMap((f) => (f.id ? [f.id] : [])))];
  map.light(ids.map((id, i) => ({ id, depth: i, certain: frames.some((f) => f.id === id && f.certain), via: i ? ids[i - 1]! : null })), true);
  map.select(null, { type: 'path', ids, edges: ids.flatMap((id, i) => (i ? graph.uses(id).filter((e) => e.to === ids[i - 1]).slice(0, 1) : [])) });
  if (ids.length) map.reveal(ids);
  renderLeft();
}
function renderTrace(): void {
  const area = h('textarea', { value: traceText, spellcheck: false, 'aria-label': t('trace.open'), placeholder: t('trace.placeholder'), rows: frames.length ? 3 : 9, oninput: () => {
    traceText = area.value;
    const at = area.selectionStart;
    readTrace();
    const next = side.querySelector('textarea');
    next?.focus();
    next?.setSelectionRange(at, at);
  } });
  const inside = frames.filter((f) => f.id), outside = frames.length - inside.length;
  side.replaceChildren(
    h('div', { class: 'bar' }, h('h2', {}, t('trace.open')), flat('close', t('trace.close'), () => {
      traceOpen = false;
      map.select(null, { type: 'none' });
      show(null, false);
    })),
    h('div', { class: 'scroll' },
      h('div', { class: 'paste' }, area),
      !traceText.trim() ? h('p', { class: 'note' }, t('trace.help')) : !inside.length ? h('p', { class: 'note' }, t('trace.none')) : h('p', { class: 'note' }, t('trace.order')),
      inside.map((f, i) => {
        const el = row(f.id!, () => goTo(f.id!), tag(f.certain));
        el.children[1]!.textContent = `${f.file}:${f.line}`;
        el.title = f.raw;
        return h('div', { class: 'frame' }, h('span', {}, String(i + 1)), el);
      }),
      outside > 0 && h('p', { class: 'note' }, t('trace.outside', { n: outside })),
    ),
  );
}
document.addEventListener('paste', (e) => {
  if ((e.target as HTMLElement).closest?.('input, textarea') || settingsOpen()) return;
  const text = e.clipboardData?.getData('text/plain') ?? '';
  if (graph.results.size && trace(graph, text, repo?.path).some((f) => f.id)) openTrace(text);
});

// ---- kaldığın yerden devam ----
let dirtyNow: string[] = [];
function renderResume(): (HTMLElement | null)[] {
  const last = [...new Set(trail.toReversed())].filter((id) => graph.has(id)).slice(0, 6);
  return [
    ...(dirtyNow.length ? [h('h3', { class: 'sect' }, t('resume.dirty'), h('span', {}, num(dirtyNow.length))), ...long(dirtyNow.map((f) => row(f, () => goTo(f), graph.has(f) ? null : h('span', { class: 'tag' }, t('impact.removed')))), 5), h('div', { class: 'run' }, h('button', { class: 'btn', onclick: () => openTab('risk') }, t('resume.risk')))] : []),
    ...(last.length ? [h('h3', { class: 'sect' }, t('resume.last')), ...last.map((id) => row(id, () => goTo(id)))] : []),
  ];
}
async function loadDirty(): Promise<void> {
  const g = graph, r = await bridge.invoke('query', 'dirty');
  if (g !== graph) return;
  dirtyNow = 'ok' in r ? r.ok : [];
  if (tab === 'impact' && !shown && !traceOpen) renderLeft();
}
let opened = false, keptText = '';
/** Yer değiştikçe saklanır; program kapanınca kaldığı yer bilinir. */
function keep(): void {
  if (!opened || past.active()) return;
  const now: Kept = { trail: trail.slice(-30), selected, view: map.camera, checks, notes: notes.notes(), tours: notes.tours(), moves: map.moves as Record<string, [number, number]> }, text = JSON.stringify(now);
  if (text === keptText) return;
  keptText = text;
  void bridge.invoke('keep', repo!.path, now);
}
setInterval(keep, 1500);
addEventListener('pagehide', keep);
function resume(k: Kept | null): void {
  checks = k?.checks && typeof k.checks === 'object' ? k.checks : {};
  trail = Array.isArray(k?.trail) ? k.trail.filter((x) => typeof x === 'string') : [];
  at = trail.length - 1;
  if (typeof k?.selected === 'string' && (graph.has(k.selected) || map.layout.byId.has(k.selected))) select(k.selected, false);
  if (!(k?.view && map.restore(k.view)) && selected) map.flyTo(selected);
}

// ---- testler: yalnızca düğmeye basınca çalışır ----
let testRun: { state: 'running' | 'passed' | 'failed' | 'stopped'; text: string; unknown: string[] } | null = null;
const testDock = h('section', { class: 'tests', hidden: true, 'aria-label': t('tests.output') }), testOut = h('pre', { tabindex: 0 });
function renderTests(): void {
  testDock.hidden = !testRun;
  if (!testRun) return;
  const on = testRun.state === 'running';
  testDock.replaceChildren(
    h('div', { class: 'bar' }, h('h2', { class: testRun.state }, t(`tests.${testRun.state}`)), on ? h('button', { class: 'btn', onclick: () => void bridge.invoke('stopTests') }, t('tests.stop')) : flat('close', t('tests.close'), () => ((testRun = null), renderTests(), renderLeft()))),
    ...(on ? [h('progress')] : []),
    ...(testRun.unknown.length ? [h('p', { class: 'note' }, t('tests.unknown', { files: testRun.unknown.join(', ') }))] : []),
    testOut,
  );
  testOut.hidden = !testRun.text;
}
function testButton(tests: { file: string; certain: boolean }[]): HTMLElement[] {
  const all = [...graph.results.keys()].filter(isTest);
  if (!all.length) return [];
  const busy = testRun?.state === 'running', run = (files: string[]) => () => void bridge.invoke('runTests', files);
  return [h('div', { class: 'run' },
    tests.length ? h('button', { class: 'btn', disabled: busy, onclick: run(tests.map((x) => x.file)) }, icon('play'), t('tests.run', { n: tests.length })) : h('p', { class: 'muted' }, t('tests.none')),
    // Dinamik bağlantı yüzünden bir test kaçmış olabilir; hepsini çalıştırma yolu hep açık.
    tests.length < all.length && h('button', { class: 'text', disabled: busy, onclick: run(all) }, t('tests.all', { n: all.length })),
    h('small', {}, t('tests.help')),
  )];
}

// ---- yol takibi ----
const flow: FlowTab = flowTab({
  graph: () => graph, panel, row, tag, flat, long, goTo, title, place, allowed: (certain) => settings.possible || certain,
  close: () => select(null), again: () => renderLeft(),
  light: (ids, edges) => {
    panelRun++;
    selected = null;
    map.setFocus(null);
    map.select(ids[0] ?? null, { type: 'path', ids, edges });
    map.reveal(ids);
  },
});

// ---- sol panel: etki, yollar, commit riski, sağlık ----
type Tab = 'impact' | 'flow' | 'risk' | 'health' | 'past' | 'notes' | 'run';
const TABS: readonly Tab[] = ['impact', 'flow', 'risk', 'health', 'past'];
let tab: Tab = 'impact';
const tabs = h('div', { class: 'tabs', role: 'tablist' }), side = h('div', { class: 'body', role: 'tabpanel', id: 'side' });
left.replaceChildren(tabs, side, testDock);
function openTab(next: Tab): void {
  showLeft(true);
  if (next !== 'past') past.leave();
  if (next !== 'risk') comparing.leave();
  tab = next;
  renderLeft();
  if (next === 'impact' && !shown && !traceOpen && opened) void loadDirty();
  if (next === 'risk') void loadRisk(true);
  if (next === 'health') {
    void loadHealth();
    if (!auditNow) void loadAudit();
    if (!scoring) void loadScores(); // arada yeni commit atılmış olabilir
  }
  if (next === 'past' && opened) past.open();
  if (next === 'run') opened && runs.open();
  else runs.leave();
}
function renderLeft(): void {
  tabs.replaceChildren(...TABS.map((x) => h('button', { role: 'tab', 'aria-selected': String(tab === x), 'aria-controls': 'side', tabindex: tab === x || ((tab === 'notes' || tab === 'run') && x === 'impact') ? 0 : -1, onclick: () => openTab(x) }, t(`tab.${x}`))));
  left.setAttribute('aria-label', t(`tab.${tab}`));
  const top = side.dataset.tab === tab ? (side.querySelector('.scroll')?.scrollTop ?? 0) : 0;
  side.dataset.tab = tab;
  if (tab === 'impact') renderImpact();
  else if (tab === 'risk') renderRisk();
  else if (tab === 'flow') flow.render(side);
  else if (tab === 'past') past.render(side);
  else if (tab === 'notes') notes.render(side);
  else if (tab === 'run') runs.render(side);
  else health(side, { unused: unusedNow, audit: auditNow, scores: scoresNow, scoring });
  side.querySelector('.scroll')?.scrollTo(0, top);
}
tabs.addEventListener('keydown', (e) => {
  const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? TABS.length - 1 : 0;
  if (!by) return;
  openTab(TABS[(TABS.indexOf(tab) + by) % TABS.length]!);
  tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
});

let riskBase = 'HEAD', riskNow: Risk | 'error' | null = null, riskBusy = false, riskRun = 0;
async function loadRisk(light: boolean): Promise<void> {
  if (!graph.results.size) return;
  const run = ++riskRun;
  riskBusy = true;
  renderLeft();
  const r = await bridge.invoke('query', 'risk', riskBase);
  if (run !== riskRun) return;
  riskBusy = false;
  riskNow = 'ok' in r ? r.ok : 'error';
  if (light && tab === 'risk' && riskNow !== 'error') lightRisk(riskNow);
  else renderLeft();
}
function lightRisk(r: Risk): void {
  if (!r.items.length) return show(null, false);
  show({ key: 'r:' + r.base, impact: null, title: t('risk.title', { base: r.base }), items: r.items, removed: r.changed.filter((c) => c.change === 'removed').map((c) => c.id), broken: r.broken }, true);
}
function renderRisk(): void {
  if (comparing.active()) return comparing.render(side);
  const base = h('input', { type: 'text', value: riskBase, 'aria-label': t('risk.base'), spellcheck: false, onchange: () => ((riskBase = base.value.trim() || 'HEAD'), void loadRisk(true)) });
  const r = riskNow, parts: (HTMLElement | null)[] = [];
  if (r === 'error') parts.push(h('p', { class: 'note' }, t('risk.error')));
  else if (r) {
    const n = r.items.filter((i) => i.depth > 0).length;
    parts.push(h('div', { class: 'sum' }, h('strong', { class: 'level ' + r.level }, t(`risk.level.${r.level}`)),
      r.level !== 'none' && h('span', { class: 'muted' }, t('risk.summary', { files: r.files.length, changed: r.changed.length, n })),
      r.level === 'none' && r.files.length > 0 && h('span', { class: 'muted' }, t('risk.noCode', { n: r.files.length })),
      r.level === 'low' && hasTests() && h('p', {}, t('risk.low')),
      r.why.map((w) => h('p', {}, t(`risk.why.${w}`))),
    ));
    if (r.level !== 'none') {
      parts.push(...brokenRows(r.broken));
      if (r.untested.length && hasTests()) parts.push(heading(t('risk.untested'), 'untested', r.untested.length), ...long(r.untested.map((id) => row(id, () => goTo(id))), 20));
      if (r.tests.length) parts.push(heading(t('risk.tests'), 'tested', r.tests.length), ...long(r.tests.map((x) => row(x.file, () => goTo(x.file), tag(x.certain))), 10));
      parts.push(...testButton(r.tests));
      const kinds = new Map(r.changed.map((c) => [c.id, c.change]));
      parts.push(heading(t('impact.changed'), '', r.changed.length), ...long(r.changed.map((c) => row(c.id, () => goTo(graph.has(c.id) ? c.id : fileOf(c.id)), kinds.get(c.id) === 'changed' ? null : h('span', { class: 'tag' }, t(c.change === 'added' ? 'impact.added' : 'impact.removed')))), 20));
      const reached = r.items.filter((i) => i.depth > 0 && allowed(i)), list = checklist('r:' + r.base, r.items);
      parts.push(list.bar);
      if (reached.length) parts.push(heading(t('impact.direct'), 'h2', reached.filter((i) => i.depth === 1).length), ...long(reached.filter((i) => i.depth === 1).map((i) => list.row(i, tag(i.certain))), 20));
      const far = reached.filter((i) => i.depth > 1);
      if (far.length) parts.push(heading(t('impact.indirect'), 'h3', far.length), ...long(far.map((i) => list.row(i, tag(i.certain))), 20));
      parts.push(h('p', { class: 'note' }, t('risk.note')));
    }
  }
  side.replaceChildren(
    h('div', { class: 'base' }, h('label', {}, t('risk.base'), base), flat('refresh', t('risk.refresh'), () => void loadRisk(true)), r && r !== 'error' && r.items.length > 0 && flat('fit', t('risk.show'), () => (lightRisk(r), map.reveal(r.items.filter(allowed).map((i) => i.id))))),
    riskBusy ? h('progress', { 'aria-label': t('risk.loading') }) : h('div', { class: 'gap' }),
    h('div', { class: 'scroll' }, parts, h('div', { class: 'run' }, h('button', { class: 'btn', onclick: () => (show(null, false), select(null), comparing.enter()) }, icon('route'), t('compare.open')))),
  );
}

let unusedNow: Unused[] | 'error' | null = null, healthRun = 0;
async function loadHealth(): Promise<void> {
  if (!graph.results.size) return;
  const run = ++healthRun;
  const r = await bridge.invoke('query', 'unused');
  if (run !== healthRun) return;
  unusedNow = 'ok' in r ? r.ok : 'error';
  if (tab === 'health') renderLeft();
}
const day = (seconds: number): string => new Date(seconds * 1000).toLocaleDateString(langOf(settings), { day: 'numeric', month: 'short', year: 'numeric' });
/** Bir yolu ya da birkaç yeri haritada gösterir. */
function lightPlaces(ids: string[], edges: Edge[] = []): void {
  if (!past.active()) select(null);
  map.select(ids[0] ?? null, { type: 'path', ids, edges });
  map.reveal(ids);
}
const health = healthTab({
  graph: () => graph, row, tag, long, goTo, place, light: lightPlaces, hasTests, tested, day,
  goLine: (file, line) => goPlace(`${file}:${line}`),
  allowed: (certain) => settings.possible || certain,
  again: () => renderLeft(),
  scores: (run) => void bridge.invoke(run ? 'startScores' : 'stopScores'),
  fixes: () => ({ n: fixes.length, rows: () => long(fixes.map(fixRow), 20) }),
});
let auditNow: HealthState['audit'] = null, auditRun = 0, scoresNow: HealthState['scores'] = null, scoring: HealthState['scoring'] = null;
const AUDITED: readonly Layer[] = ['copies', 'rules', 'todos'];
async function loadAudit(): Promise<void> {
  if (!graph.results.size) return;
  const run = ++auditRun, r = await bridge.invoke('query', 'audit');
  if (run !== auditRun) return;
  auditNow = 'ok' in r ? r.ok : 'error';
  if (tab === 'health') renderLeft();
  if (AUDITED.includes(layer)) paintLayer();
}
async function loadScores(): Promise<void> {
  const g = graph, r = await bridge.invoke('query', 'scores');
  if (g !== graph) return;
  scoresNow = 'ok' in r ? r.ok : 'error'; // git yoksa geçmiş bölümü hiç görünmez
  if (tab === 'health') renderLeft();
}

// ---- notlar ve turlar ----
const notes: Notes = notesTab({
  stage: $('stage'), has: (id) => graph.has(id) || map.layout.byId.has(id), selected: () => selected, title, row, flat, long, goTo, hint, say,
  repo: () => repo?.name ?? 'repo', save: (name, text) => bridge.invoke('saveFile', name, text), moves: () => map.moves as Record<string, [number, number]>, setMoves,
  again: () => tab === 'notes' && renderLeft(),
  changed: () => map.setPins(new Map(Object.entries(notes.notes()).map(([id, n]) => [id, n.tags]))),
});
const sharing = (): ShareDeps => ({
  bridge, graph, map, fixes, source, say, version: start.version, title: repo?.name ?? 'repo', lang: langOf(settings),
  book: { notes: notes.notes(), tours: notes.tours(), moves: map.moves as Record<string, [number, number]> },
});
const runs: RunView = runView({
  bridge, graph: () => graph, selected: () => selected, row, title, flat, long, goTo, say, findPath,
  light: (items) => past.active() || map.light(items, false),
  again: () => tab === 'run' && renderLeft(),
});
function loadBook(k: Kept | null): void {
  notes.load(k);
  map.moves = cleanBook(k).moves;
  map.setPins(new Map(Object.entries(notes.notes()).map(([id, n]) => [id, n.tags])));
}

// ---- branch karşılaştırması ----
let comparePaint: ((b: Box) => Tint | null) | null = null;
const comparing: CompareView = compareView({
  bridge, graph: () => graph, row, tag, flat, long, goTo, color: (n) => map.color(n),
  allowed: (certain) => settings.possible || certain,
  again: () => tab === 'risk' && renderLeft(),
  paint(f) {
    comparePaint = f;
    $('layers').hidden = !!f;
    paintLayer();
  },
});

// ---- geçmiş ----
let pastGraph: Graph | null = null, pastPaint: ((b: Box) => Tint | null) | null = null, today: { x: number; y: number; z: number; w: number; h: number } | null = null;
const past: PastTab = pastTab({
  many: () => (repo?.dirs.length ?? 1) > 1, bridge, graph: () => graph, row, flat, long, goTo, day, light: lightPlaces, again: () => {
    if (tab === 'past') renderLeft();
    else if (selected && !selected.includes('#')) renderPartners();
  },
  color: (n) => map.color(n),
  fresh: () => evolving.clear(),
  show(g) {
    if (g && !pastGraph) today = map.camera;
    pastGraph = g;
    pastPaint = null;
    $('layers').hidden = !!g;
    map.light([], false);
    map.setFocus(null);
    map.select(null, { type: 'none' });
    map.rebuild(false);
    if (g) return;
    if (today) map.restore(today);
    paintLayer();
  },
  paint(f, present) {
    pastPaint = f;
    paintLayer();
    map.setFocus(present);
  },
});
const evolving = new Map<string, Revision[]>();
async function showEvolution(id: string): Promise<void> {
  const box = panel.querySelector<HTMLElement>('#evolution');
  if (!box) return;
  const head = h('h3', { class: 'sect' }, t('evo.title'));
  box.replaceChildren(head, h('progress', { 'aria-label': t('risk.loading') }));
  const g = graph, r = evolving.has(id) ? { ok: evolving.get(id)! } : await bridge.invoke('query', 'evolution', id);
  if (g !== graph || !box.isConnected) return;
  if ('ok' in r) evolving.set(id, r.ok);
  box.replaceChildren(head, ...('ok' in r ? long(revisions(r.ok, day), 20) : [h('p', { class: 'note' }, t('evo.error'))]));
}
function renderPartners(): void {
  const box = panel.querySelector<HTMLElement>('#partners'), list = selected && box ? past.partners(selected) : null;
  if (!box || !list?.length) return;
  box.replaceChildren(h('h3', { class: 'sect' }, t('pairs.panel'), h('span', {}, num(list.length))), ...long(list.map(({ file, pair }) => {
    const el = row(file, () => goTo(file));
    el.children[1]!.textContent = t('pairs.n', { n: pair.n, na: pair.a === file ? pair.nb : pair.na, nb: pair.a === file ? pair.na : pair.nb });
    return el;
  }), 5));
}

/** Son kayıtların uymadığı mimari kurallar: kayıt → ihlaller. */
const broke = new Map<number, Violation[]>();
function ruleRows(impact: Impact | null): HTMLElement[] {
  const list = (impact && broke.get(impact.id))?.filter((v) => settings.possible || v.certain) ?? [];
  if (!list.length) return [];
  return [heading(t('rules.broke'), 'bad', list.length), ...long(list.map((v) => {
    const el = row(v.from, () => goTo(v.from), tag(v.certain)), small = el.children[1]!;
    small.className = 'wrap';
    small.textContent = `${v.rule}: → ${v.to.startsWith('paket:') ? v.to.slice(6) : nameOf(v.to)} (${v.at}:${v.line})`;
    return el;
  }), 10)];
}
function renderImpact(): void {
  if (traceOpen) return renderTrace();
  const parts: (HTMLElement | null)[] = [];
  if (!shown) parts.push(h('p', { class: 'empty' }, t('impact.empty')), ...renderResume());
  else {
    const { removed, impact, broken } = shown, items = shown.items.filter(allowed), cut = shown.items.length - items.length;
    const maybe = items.filter((i) => !i.certain).length, checked = checklist(shown.key, shown.items);
    parts.push(h('div', { class: 'sum' }, h('strong', {}, shown.title), h('span', { class: 'muted' }, impact ? summary(impact) : t('impact.summary', { changed: items.filter((i) => i.depth === 0).length, n: items.filter((i) => i.depth > 0).length }), maybe ? ` (${t('impact.possible', { n: maybe })})` : ''), cut > 0 && h('p', { class: 'muted' }, t('impact.filtered', { n: cut }))), checked.bar);
    const trial = shown.drop;
    if (trial && !broken.some((b) => settings.possible || b.certain)) parts.push(h('p', { class: 'note' }, t('drop.free')));
    parts.push(...brokenRows(broken, trial ? 'drop.uses' : 'impact.broken'), ...ruleRows(impact));
    if (trial?.lonely.length && settings.possible) parts.push(heading(t('drop.lonely'), 'untested', trial.lonely.length), ...long(trial.lonely.map((id) => row(id, () => goTo(id), tag(false))), 10));
    const group = (key: Key, cls: string, list: ImpactItem[], gone: string[] = []): void => {
      if (!list.length && !gone.length) return;
      parts.push(h('div', { class: 'group' }, h('i', { class: 'dot ' + cls }), t(key), h('span', {}, num(list.length + gone.length))));
      const change = new Map(impact?.changed.map((c) => [c.id, c.change]));
      parts.push(
        ...long([
          ...list.map((i) => (i.depth ? (...x: (HTMLElement | null)[]) => checked.row(i, ...x) : (...x: (HTMLElement | null)[]) => row(i.id, () => goTo(i.id), ...x))(!graph.has(i.id) ? h('span', { class: 'tag' }, t('impact.gone')) : i.depth === 0 && change.get(i.id) === 'added' ? h('span', { class: 'tag' }, t('impact.added')) : tag(i.certain))),
          ...gone.map((id) => row(id, () => goTo(fileOf(id)), h('span', { class: 'tag' }, t('impact.removed')))),
        ], 30),
      );
    };
    group(trial ? 'drop.gone' : 'impact.changed', '', items.filter((i) => i.depth === 0), removed);
    group('impact.direct', 'h2', items.filter((i) => i.depth === 1));
    group('impact.indirect', 'h3', items.filter((i) => i.depth > 1));
    parts.push(...testButton(affectedTests(graph, shown.items, (impact?.files ?? []).map((path) => ({ path })))));
  }
  let clear: HTMLButtonElement;
  side.replaceChildren(
    shown ? h('div', { class: 'float' }, flat('fit', t('map.fit'), () => map.reveal(shown!.items.filter(allowed).map((i) => i.id))), flat('close', t('impact.clear'), () => show(null, false))) : '',
    h('div', { class: 'scroll' }, parts, impacts.length > 0 && h('div', { class: 'hist' },
      h('div', { class: 'bar' }, h('h2', {}, t('impact.history')),
        (clear = h('button', { class: 'text', onclick: () => {
          if (clear.dataset.sure) {
            impacts = [];
            checks = Object.fromEntries(Object.entries(checks).filter(([k]) => !k.startsWith('i:')));
            void bridge.invoke('clearImpacts');
            show(null, false);
          } else {
            clear.dataset.sure = '1';
            clear.textContent = t('impact.clearConfirm');
          }
        } }, t('impact.clearHistory')))),
      long(impacts.map((i) => h('button', { class: 'row', 'aria-current': String(shown?.impact === i), onclick: () => (select(null), showImpact(i, true)) }, h('b', {}, i.files.map((f) => nameOf(f)).join(', ')), h('small', {}, summary(i)), h('span', { class: 'tag' }, clock(i.time)))), 30),
    )),
  );
}

// ---- durum çubuğu, karşılama, hata ----
function renderStatus(): void {
  const all = graph.allEdges(), unresolved = [...graph.results.values()].reduce((n, r) => n + r.file.unresolved, 0);
  $('status').replaceChildren(
    ...(graph.results.size
      ? [
          h('span', {}, t('status.ready', { files: graph.results.size, symbols: graph.symbols.size, edges: all.length }), ` (${t(settings.possible ? 'status.possible' : 'status.hidden', { n: all.filter((e) => !e.certain).length })})`),
          h('span', {}, t('status.unresolved', { n: unresolved })),
          h('span', { class: 'push' }, t('status.watching')),
          h('span', { class: 'key' }, h('i'), t('legend.certain')),
          h('span', { class: 'key' }, h('i', { class: 'maybe' }), t('legend.possible')),
        ]
      : []),
  );
}
function welcome(recents: Recent[]): void {
  cover.replaceChildren(
    h('div', { class: 'welcome' },
      h('div', {}, logo(), h('h1', {}, t('welcome.title')), h('p', {}, t('welcome.text')), h('button', { class: 'btn main', onclick: () => void bridge.invoke('pickFolder') }, icon('folder'), t('welcome.open')), h('span', { class: 'muted' }, `  ${t('welcome.drop')}`)),
      recents.length > 0 && h('div', {}, h('h2', {}, t('welcome.recents')), recents.map((r) => {
        const el = h('div', { class: 'recent' }, h('button', { onclick: () => void bridge.invoke('openRecent', r.path) }, h('b', {}, r.name), h('small', { title: r.path }, r.path)), flat('close', t('welcome.forget'), () => (void bridge.invoke('forgetRecent', r.path), el.remove())));
        return el;
      })),
    ),
  );
}
let bar: { label: HTMLElement; progress: HTMLProgressElement } | null = null;
function loading(name: string): void {
  bar = { label: h('span', { class: 'muted' }, t('stage.list')), progress: h('progress', { max: 1 }) };
  cover.replaceChildren(h('div', { class: 'loading' }, h('strong', {}, name), bar.progress, bar.label));
}
function failed(message: string): void {
  bar = null;
  const known = message === 'worker' || message === 'missing' ? t(`error.${message}`) : message;
  cover.replaceChildren(h('div', { class: 'loading' }, h('strong', {}, t('error.title')), h('p', {}, known), h('div', { class: 'acts' }, repo && message !== 'missing' && h('button', { class: 'btn main', onclick: () => void bridge.invoke('openRecent', repo!.path) }, t('error.retry')), h('button', { class: 'btn', onclick: () => void bridge.invoke('pickFolder') }, t('repo.openOther')))));
}

// ---- ayarlar ve güncelleme ----
const dark = matchMedia('(prefers-color-scheme: dark)'), calm = matchMedia('(prefers-reduced-motion: reduce)');
function applySettings(): void {
  document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; // tema seçimi ana süreçte sisteme yansıtılır
  map.motion = settings.motion === 'system' ? !calm.matches : settings.motion === 'on';
  map.readTheme();
  map.certainOnly = !settings.possible;
  paintLayer();
}
dark.addEventListener('change', applySettings);
calm.addEventListener('change', applySettings);

const updateText = (): string => {
  const u = update;
  if (u.state === 'downloading') return t('update.downloading', { v: u.version, p: u.percent });
  if (u.state === 'ready') return t('update.ready', { v: u.version });
  if (u.state === 'error') return t('update.error', { m: u.message });
  return u.state === 'idle' ? '' : t(`update.${u.state}`);
};
function renderUpdate(): void {
  updateSlot.replaceChildren(...(update.state === 'ready' ? [h('button', { class: 'btn main', title: updateText(), onclick: () => void bridge.invoke('installUpdate') }, t('update.install'))] : []));
  const el = document.getElementById('updateText');
  if (el) el.textContent = updateText();
}
const openSettings = (query = ''): void => settingsDialog(bridge, () => settings, start.version, updateText, query);

// ---- renk katmanı ----
let layer: Layer = settings.layer, churnNow: Record<string, number> | null = null, report: CoverageReport | null = null, reportAsked = false;
const layerPick = h('select', { 'aria-label': t('layer.label'), onchange: () => setLayer(layerPick.value as Layer) }, CHOICES.layer.map((v) => h('option', { value: v }, t(`layer.${v}`))));
const layerKey = h('div', { class: 'keys' });
$('layers').append(h('label', {}, t('layer.label'), layerPick), layerKey);
function setLayer(next: Layer): void {
  layer = next;
  layerPick.value = next;
  paintLayer();
  if (next === 'coverage' && graph.results.size) void loadReport();
  if (AUDITED.includes(next) && !auditNow) void loadAudit();
  if (next === 'churn' && !churnNow && graph.results.size) {
    const g = graph;
    void bridge.invoke('query', 'churn').then((r) => {
      if (g !== graph) return;
      churnNow = 'ok' in r ? r.ok : {};
      paintLayer();
    });
  }
}
async function loadReport(): Promise<void> {
  const g = graph, r = await bridge.invoke('query', 'coverage');
  if (g !== graph) return;
  report = 'ok' in r ? r.ok : null;
  reportAsked = true;
  paintLayer();
  if (selected && layer === 'coverage') select(selected, false);
}
function reportKeys(): HTMLElement[] {
  if (!reportAsked) return [];
  if (!report) return [h('span', {}, t('layer.coverage.none'))];
  const day = new Date(report.time).toLocaleString(langOf(settings), { dateStyle: 'medium', timeStyle: 'short' });
  return [h('span', {}, h('i', { class: 'tested' }), t('layer.coverage.yes')), h('span', {}, h('i', { class: 'untested' }), t('layer.coverage.no')), h('span', { title: report.paths.join('\n') }, t('layer.coverage.time', { day }) + (report.stale.length ? ` · ${t('layer.coverage.stale', { n: report.stale.length })}` : ''))];
}
function auditKeys(a: Audit | null, swatch: (cls: string, key: Key, n?: number) => HTMLElement): HTMLElement[] {
  if (!a) return [];
  if (layer === 'copies') return [swatch('complexity low', 'layer.copies.low'), swatch('complexity', 'layer.copies.high')];
  if (layer === 'todos') return a.todos.length ? [swatch('churn', 'layer.todos.key', a.todos.length)] : [h('span', {}, t('todos.none'))];
  return a.rules.exists ? [swatch('untested', 'layer.rules.from', a.rules.violations.length), swatch('churn', 'layer.rules.to')] : [h('span', {}, t('layer.rules.none'))];
}
function paintLayer(): void {
  if (pastGraph || comparePaint) return map.setLayer(pastGraph ? pastPaint : comparePaint);
  const found = auditNow === 'error' ? null : auditNow;
  map.setLayer(painter(layer, graph, (n) => map.color(n), tested, churnNow ?? {}, report?.files ?? {}, found));
  const swatch = (cls: string, key: Key, n = 0): HTMLElement => h('span', {}, h('i', { class: cls }), t(key, { n }));
  const most = Math.max(0, ...Object.values(churnNow ?? {}));
  layerKey.replaceChildren(...(layer === 'none' ? [] : AUDITED.includes(layer) ? auditKeys(found, swatch) : layer === 'coverage' ? reportKeys() : layer === 'churn' ? (churnNow && !most ? [h('span', {}, t('layer.churn.empty'))] : [swatch('churn low', 'layer.churn.low'), swatch('churn', 'layer.churn.high', most)]) : layer === 'complexity' ? [swatch('complexity low', 'layer.complexity.low'), swatch('complexity', 'layer.complexity.high')] : hasTests() ? [swatch('tested', 'layer.tests.yes'), swatch('tested low', 'layer.tests.maybe'), swatch('untested', 'layer.tests.no')] : [h('span', {}, t('health.untested.noTests'))]));
}

/** `dosya`, `dosya:satır` ya da `dosya#ad`. */
function goPlace(place: string): void {
  const m = /^(.*):(\d+)$/.exec(place), file = m ? m[1]! : place, line = Number(m?.[2]);
  const inside = m ? graph.at(file, line) : null;
  const id = graph.has(place) ? place : (inside ?? (graph.has(file) ? file : search(graph, place)[0]));
  if (id) goTo(id);
}

// ---- olaylar ----
const shape = (f: { symbols: { id: string; line: number; endLine: number }[] } | undefined): string => f?.symbols.map((s) => `${s.id}:${s.endLine - s.line}`).join('|') ?? '-';

let refreshTimer = 0;
function onEvent(e: AppEvent): void {
  switch (e.type) {
    case 'notice':
      say(t(e.key));
      return hint(t(e.key), 6000);
    case 'opening':
      opened = false;
      arrange(false);
      notes.stop();
      runs.reset();
      repo = { path: e.path, name: e.name, dirs: e.dirs };
      repoButton.firstElementChild!.textContent = e.name;
      stopPath();
      trail = [];
      at = -1;
      testedCache = churnNow = riskNow = unusedNow = report = auditNow = scoresNow = scoring = null;
      auditRun++;
      evolving.clear();
      broke.clear();
      past.leave();
      past.reset();
      comparing.leave();
      comparing.reset();
      reportAsked = traceOpen = false;
      traceText = '';
      dirtyNow = [];
      focusDepth = 0;
      riskRun++;
      healthRun++;
      riskBusy = false;
      riskBase = 'HEAD';
      testRun = null;
      renderTests();
      loading(e.name);
      break;
    case 'progress':
      if (!bar) break;
      bar.label.textContent = t(`stage.${e.stage}`);
      if (e.total) {
        bar.progress.max = e.total;
        bar.progress.value = e.done;
      } else bar.progress.removeAttribute('value');
      break;
    case 'opened':
      graph = new Graph();
      sources.clear();
      for (const f of e.files) graph.set(f);
      fixes = e.fixes;
      graph.fix(fixes);
      impacts = e.impacts;
      shown = null;
      map.light([], false);
      select(null);
      loadBook(e.kept);
      map.rebuild(false);
      setLayer(layer);
      resume(e.kept);
      opened = true;
      openTab(tab);
      renderStatus();
      if (e.files.length) cover.replaceChildren();
      else cover.replaceChildren(h('div', { class: 'loading' }, h('strong', {}, e.name), h('p', {}, t('status.empty')), h('button', { class: 'btn', onclick: () => void bridge.invoke('pickFolder') }, t('repo.openOther'))));
      bar = null;
      break;
    case 'patch': {
      let moved = e.deleted.length > 0;
      for (const f of e.deleted) (graph.delete(f), sources.delete(f));
      for (const f of e.files) {
        moved ||= shape(graph.results.get(f.file.path)) !== shape(f);
        graph.set(f);
        sources.delete(f.file.path);
      }
      testedCache = null;
      if (tab !== 'health' && !AUDITED.includes(layer)) auditNow = null; // açılınca yeniden hesaplanır
      if (moved) map.rebuild(true);
      if (layer !== 'none') paintLayer();
      if (layer === 'coverage') void loadReport(); // değişen dosyanın satırları artık tutmuyor
      if (e.impact) {
        impacts = [e.impact, ...impacts].slice(0, 200);
        if (e.broke.length) broke.set(e.impact.id, e.broke);
        // Geçmişe bakılırken harita bugüne atlamaz; kayıt Etki sekmesinde bekler.
        if (!past.active()) showImpact(e.impact, true);
        say(summary(e.impact));
      }
      // Not yazılırken panel yeniden kurulmaz; imleç kaybolmasın.
      if (selected && panel.querySelector('.step') === null && !document.activeElement?.closest('.notebox')) {
        const top = panel.querySelector('.scroll')?.scrollTop ?? 0;
        select(selected, false);
        panel.querySelector('.scroll')?.scrollTo(0, top);
      }
      renderStatus();
      map.refresh();
      // Açık sekme kayıtlar durulunca kendini yeniler.
      clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => (tab === 'risk' ? void loadRisk(false) : tab === 'health' ? (void loadHealth(), void loadAudit()) : AUDITED.includes(layer) ? void loadAudit() : tab === 'flow' ? (renderLeft(), flow.refresh()) : !shown && !traceOpen && void loadDirty()), 700);
      break;
    }
    case 'failed':
      failed(e.message);
      break;
    case 'update':
      update = e.update;
      renderUpdate();
      break;
    case 'settings': {
      const old = settings;
      settings = e.settings;
      if (langOf(old) !== langOf(settings)) {
        sessionStorage.setItem('settings', '1');
        return void bridge.invoke('reload');
      }
      if (old.layer !== settings.layer) setLayer(settings.layer);
      applySettings();
      if (old.possible !== settings.possible || old.depth !== settings.depth) {
        if (selected) select(selected, false);
        show(shown, false);
        renderStatus();
        map.refresh();
      }
      break;
    }
    case 'score':
      if (e.state === 'start') scoring = { done: 0, total: 0 };
      else if (e.state === 'point') {
        scoring = { done: e.done, total: e.total };
        if (Array.isArray(scoresNow)) scoresNow = scoresNow.map((p) => (p.hash === e.hash ? { ...p, score: e.score, known: true } : p));
      } else {
        scoring = null;
        if (e.state === 'failed') hint(t('score.failed'), 5000);
      }
      if (tab === 'health') renderLeft();
      break;
    case 'compare':
      comparing.on(e);
      break;
    case 'mini':
      miniButton.setAttribute('aria-pressed', String(e.open));
      break;
    case 'goto':
      goPlace(e.place);
      break;
    case 'record':
      return runs.on(e);
    case 'test':
      if (e.state === 'start') {
        testRun = { state: 'running', text: '', unknown: [] };
        testOut.textContent = '';
      } else if (!testRun) break;
      else if (e.state === 'output') {
        const first = !testRun.text, end = testOut.scrollTop + testOut.clientHeight >= testOut.scrollHeight - 30;
        testRun.text = (testRun.text + e.text).slice(-200_000);
        testOut.textContent = testRun.text;
        if (end) testOut.scrollTop = testOut.scrollHeight;
        if (!first) break;
      } else {
        testRun.state = e.code === null ? 'stopped' : e.code ? 'failed' : 'passed';
        testRun.unknown = e.unknown;
        say(t(`tests.${testRun.state}`));
      }
      renderTests();
      if (e.state !== 'output') renderLeft();
  }
}
map.onStep = (b) => {
  if (past.active()) return map.select(b.id, { type: 'none' }), map.ensure(b.id), past.pick(b.id);
  select(b.id);
  map.ensure(b.id);
  const { by, uses } = linksOf(b.id);
  say(t('say.links', { kind: kindOf(b.id), name: title(b.id), by: by.length, uses: uses.length }));
};
map.onPick = (b) => {
  if (past.active()) return map.select(b?.id ?? null, { type: 'none' }), past.pick(b?.id ?? null);
  if (pathFrom) return b && b.kind !== 'folder' ? picked(pathFrom, b.id) : undefined;
  select(b?.id ?? null);
};

const settingsOpen = (): boolean => $<HTMLDialogElement>('settings').open;
document.addEventListener('keydown', (e) => {
  if (!settingsOpen() && e.ctrlKey && (e.key === 'k' || e.key === 'f' || e.key === 'p')) {
    e.preventDefault();
    input.focus();
    input.select();
  } else if (e.ctrlKey && e.key === 'o') {
    e.preventDefault();
    void bridge.invoke('pickFolder');
  } else if (e.ctrlKey && e.key === 'm') {
    e.preventDefault();
    void bridge.invoke('mini');
  } else if (e.key === 'F1' || (e.ctrlKey && e.key === ',')) {
    e.preventDefault();
    openSettings(e.key === 'F1' ? t('settings.group.keys') : '');
  } else if (settingsOpen()) return;
  else if (e.ctrlKey && '1234567'.includes(e.key)) {
    e.preventDefault();
    openTab(TABS[Number(e.key) - 1] ?? (e.key === '6' ? 'notes' : 'run'));
    tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    travel(e.key === 'ArrowLeft' ? -1 : 1);
  } else if (e.ctrlKey && e.key === 'z' && map.arranging && !(e.target as HTMLElement).closest?.('input, textarea')) {
    e.preventDefault();
    unmove();
  } else if (notes.playing() && (e.key === 'PageDown' || e.key === 'PageUp')) {
    e.preventDefault();
    notes.step(e.key === 'PageDown' ? 1 : -1);
  } else if (e.key === 'F6') {
    e.preventDefault();
    const stops = [input, ...(left.hidden ? [] : [tabs.querySelector<HTMLElement>('[aria-selected="true"]')!]), $('over'), ...(panel.hidden ? [] : [panel.querySelector<HTMLElement>('button')!])];
    const here = stops.findIndex((x) => x === document.activeElement || (x.closest('aside') ?? x).contains(document.activeElement));
    stops[(here + (e.shiftKey ? stops.length - 1 : 1)) % stops.length]!.focus();
  } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && document.activeElement?.closest('.side') && document.activeElement.matches('.row')) {
    // Listelerde oklarla satır satır.
    e.preventDefault();
    const rows = [...document.activeElement.closest('.side')!.querySelectorAll<HTMLElement>('.row')];
    rows[rows.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
  } else if (e.key === 'Escape' && !settingsOpen()) {
    if (!repoMenu.hidden) repoMenu.hidden = true;
    else if (pathFrom) stopPath();
    else if (notes.playing()) notes.stop();
    else if (map.arranging) arrange(false);
    else if (past.active()) past.leave(), renderLeft();
    else if (!selected && comparing.active()) comparing.leave(), renderLeft();
    else if (selected || flow.open()) select(null);
    else if (shown) show(null, false);
  }
});
for (const type of ['dragover', 'dragleave', 'drop'] as const)
  document.addEventListener(type, (e) => {
    e.preventDefault();
    document.body.classList.toggle('drop', type === 'dragover');
    const f = type === 'drop' && e.dataTransfer?.files[0];
    if (f) void bridge.openDropped(f);
  });

panel.setAttribute('aria-label', t('panel.code'));
applySettings();
renderLeft();
renderUpdate();
if (!start.busy) welcome(start.recents);
ready = true;
for (const e of early.splice(0)) onEvent(e);
if (sessionStorage.getItem('settings')) (sessionStorage.removeItem('settings'), openSettings());
// Uçtan uca test ve hız ölçümü için salt okunur erişim.
(window as unknown as { __fnatlas: unknown }).__fnatlas = { map, runs, notes, sharedPage: (o: { code: boolean; notes: boolean }) => sharedPage(sharing(), o), openTrace, setFocus, startLink, flow, openTab, fixes: () => fixes, graph: () => graph, shown: () => shown, selected: () => selected, select, goTo, findPath, whatIf, past, audit: () => auditNow, scores: () => scoresNow };
