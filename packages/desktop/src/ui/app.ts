import { Graph } from '@fnatlas/core/graph';
import type { Risk, Unused } from '@fnatlas/core';
import { fileOf, nameOf, type Broken, type Edge, type Impact, type ImpactItem, type PathStep } from '@fnatlas/core/model';
import { affectedTests, callable, cycles, isTest, testedBy } from '@fnatlas/core/reach';
import type { AppEvent, Bridge, Layer, Recent, Settings, UpdateState } from '../api.ts';
import { $, h, icon } from './dom.ts';
import { codeLines } from './highlight.ts';
import { clock, num, setLang, t, type Key, type Lang } from './i18n.ts';
import { painter } from './layers.ts';
import { logo } from './logo.ts';
import { MapView } from './map.ts';
import { search } from './search.ts';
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
let repo: { path: string; name: string } | null = null;
let impacts: Impact[] = [];
/** Haritada yanan sonuç: gerçek bir kayıt ya da "değişse ne etkilenir?" denemesi. */
let shown: { impact: Impact | null; title: string; items: ImpactItem[]; removed: string[]; broken: Broken[] } | null = null;
let selected: string | null = null;
let pathFrom: string | null = null;
const sources = new Map<string, string | null>();

const map = new MapView($('map'), $('over'), () => graph);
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
$('top').append(h('div', { class: 'brand' }, logo(), repoButton, repoMenu), find, h('div', { class: 'right' }, updateSlot, impactButton, flat('gear', t('top.settings'), () => openSettings())));
$('tools').append(flat('plus', t('map.zoomIn'), () => map.zoom(1.4)), flat('minus', t('map.zoomOut'), () => map.zoom(1 / 1.4)), flat('fit', t('map.fit'), () => map.fit()));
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
  if (pathFrom) return findPath(pathFrom, id);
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
    ...(recents.length ? [h('hr')] : []),
    ...recents.map((r) => h('button', { class: 'opt', title: r.path, onclick: close(() => void bridge.invoke('openRecent', r.path)) }, h('span', {}, r.name), h('small', {}, '\u200e' + r.path))),
  );
  repoMenu.hidden = false;
  repoMenu.querySelector('button')?.focus();
}
document.addEventListener('pointerdown', (e) => {
  if (!repoMenu.hidden && !repoMenu.contains(e.target as Node) && !repoButton.contains(e.target as Node)) repoMenu.hidden = true;
});

// ---- seçim ve yan panel ----
function linksOf(id: string): { by: Edge[]; uses: Edge[] } {
  // Dosya ve sınıfta, içindekilerin dışarıyla bağları gösterilir.
  const own = new Set<string>([id]);
  if (id.endsWith('/')) for (const r of graph.results.values()) if (r.file.path.startsWith(id)) own.add(r.file.path);
  for (const f of [...own]) for (const s of graph.results.get(f)?.symbols ?? []) own.add(s.id);
  const queue = [...own];
  for (let i = 0; i < queue.length; i++) for (const c of graph.childrenOf(queue[i]!)) if (!own.has(c)) (own.add(c), queue.push(c));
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
  selected = id !== null && (graph.has(id) || map.layout.byId.has(id)) ? id : null;
  if (selected && keep && trail[at] !== selected) (trail = [...trail.slice(Math.max(0, at - 99), at + 1), selected]), (at = trail.length - 1);
  if (!selected) {
    panel.hidden = true;
    map.select(null, { type: 'none' });
    return;
  }
  const { by, uses } = linksOf(selected);
  map.select(selected, { type: 'links', edges: [...by, ...uses] });
  void renderPanel(selected, by, uses);
}
function goTo(id: string, keep = true): void {
  select(id, keep);
  map.flyTo(id);
}

function why(e: Edge): HTMLElement {
  const file = e.at ?? fileOf(e.from);
  const key = (e.reason === 'resolved' || e.reason === 'script-tag' ? `why.${e.reason}.${e.kind}` : `why.${e.reason}`) as Key;
  const pre = h('pre', {}, h('code', {}, '…'));
  void source(file).then((s) => pre.replaceChildren(...(s === null ? [h('code', {}, t('panel.noSource'))] : codeLines(s, e.line - 1, e.line, false).map((l) => (l.firstChild?.nodeType === Node.TEXT_NODE && (l.firstChild.textContent = l.firstChild.textContent!.trimStart()), l)))));
  return h('div', { class: 'proof' }, h('p', {}, t(key)), pre, h('button', { class: 'text', onclick: () => void openEditor(file, e.line) }, t('why.at', { file, line: e.line })), e.count > 1 && h('p', { class: 'muted' }, t('why.count', { n: e.count })));
}
function linkItem(e: Edge, id: string): HTMLElement {
  const box = h('div', { class: 'item' }, row(id, () => goTo(id), tag(e.certain)));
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
  const code = h('div');
  const body = h('div', { class: 'scroll' },
    info && !info.analyzed ? h('p', { class: 'note' }, t('panel.notAnalyzed')) : [...sect('panel.usedBy', by, (e) => e.from, 'panel.noUsedBy', 'by'), ...sect('panel.uses', uses, (e) => e.to, 'panel.noUses', '')],
    !s && info && info.unresolved > 0 && h('p', { class: 'note' }, t('panel.unresolved', { n: info.unresolved })),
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
        file && info?.analyzed && h('button', { class: 'btn', onclick: () => startPath(id) }, icon('route'), t('panel.path')),
      ),
    ),
    body,
  );
  panel.hidden = false;
  if (!file) return;
  const text = await source(file);
  if (run !== panelRun) return;
  code.append(h('h3', { class: 'sect' }, t('panel.code')));
  if (text === null) return void code.append(h('p', { class: 'note' }, t('panel.noSource')));
  const from = s ? Math.max(0, s.line - 4) : 0, to = s ? s.endLine + 3 : 4000;
  const lines = codeLines(text, from, Math.min(to, from + 4000), !/\.(?:[cm]?[jt]sx?|json|css|scss|html?)$/i.test(file));
  code.append(h('div', { class: 'code' }, lines.map((l, i) => h('div', { 'data-n': from + i + 1, class: s && from + i + 1 >= s.line && from + i + 1 <= s.endLine ? 'in' : '' }, l))));
}

// ---- iki yer arasındaki yol ----
function startPath(id: string): void {
  pathFrom = id;
  find.classList.add('pick');
  input.placeholder = t('search.pathPlaceholder');
  hint(t('path.pick'));
  input.focus();
}
function stopPath(): void {
  pathFrom = null;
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
  map.select(from, { type: 'path', ids, edges });
  map.reveal(ids);
}

// ---- etki ----
const allowed = (i: ImpactItem): boolean => (settings.possible || i.certain) && (!settings.depth || i.depth <= settings.depth);
function show(next: typeof shown, animate: boolean): void {
  shown = next;
  map.light(next?.items.filter(allowed) ?? [], animate);
  renderLeft();
}
function showImpact(i: Impact, animate: boolean): void {
  show({ impact: i, title: i.files.map((f) => nameOf(f)).slice(0, 3).join(', ') + (i.files.length > 3 ? ` +${i.files.length - 3}` : ''), items: i.items, removed: i.changed.filter((c) => c.change === 'removed').map((c) => c.id), broken: i.broken ?? [] }, animate);
}
function whatIf(id: string): void {
  const seeds = id.includes('#') ? [id] : [id, ...(graph.results.get(id)?.symbols.map((s) => s.id) ?? [])];
  const items = graph.impact(seeds);
  showLeft(true);
  tab = 'impact';
  show({ impact: null, title: t('impact.whatIf', { name: title(id) }), items, removed: [], broken: [] }, true);
  map.select(id, { type: 'none' });
  map.reveal(items.filter(allowed).map((i) => i.id));
}
const summary = (i: Impact): string => {
  const n = i.items.filter((x) => x.depth > 0).length;
  return (n ? t('impact.summary', { changed: i.changed.length, n }) : t('impact.none')) + (i.broken?.length ? ` · ${t('broken.count', { n: i.broken.length })}` : '');
};
const heading = (label: string, cls: string, n: number): HTMLElement => h('div', { class: 'group' }, h('i', { class: 'dot ' + cls }), label, h('span', {}, num(n)));
function brokenRows(list: Broken[]): HTMLElement[] {
  const seen = list.filter((b) => settings.possible || b.certain);
  if (!seen.length) return [];
  return [heading(t('impact.broken'), 'bad', seen.length), ...long(seen.map((b) => {
    const el = row(b.id, () => goTo(b.id), tag(b.certain));
    const [, small] = el.children;
    small!.textContent = `${t(`broken.${b.reason}`, { target: nameOf(b.target), given: b.given ?? 0, min: b.params?.min ?? 0, max: b.params?.max ?? 0 })} (${fileOf(b.id)}:${b.line})`;
    small!.className = 'wrap';
    return el;
  }), 20)];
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

// ---- sol panel: etki, commit riski, sağlık ----
type Tab = 'impact' | 'risk' | 'health';
let tab: Tab = 'impact';
const tabs = h('div', { class: 'tabs', role: 'tablist' }), side = h('div', { class: 'body', role: 'tabpanel', id: 'side' });
left.replaceChildren(tabs, side, testDock);
function openTab(next: Tab): void {
  showLeft(true);
  tab = next;
  renderLeft();
  if (next === 'risk') void loadRisk(true);
  if (next === 'health') void loadHealth();
}
function renderLeft(): void {
  tabs.replaceChildren(...(['impact', 'risk', 'health'] as const).map((x) => h('button', { role: 'tab', 'aria-selected': String(tab === x), 'aria-controls': 'side', tabindex: tab === x ? 0 : -1, onclick: () => openTab(x) }, t(`tab.${x}`))));
  left.setAttribute('aria-label', t(`tab.${tab}`));
  const top = side.dataset.tab === tab ? (side.querySelector('.scroll')?.scrollTop ?? 0) : 0;
  side.dataset.tab = tab;
  if (tab === 'impact') renderImpact();
  else if (tab === 'risk') renderRisk();
  else renderHealth();
  side.querySelector('.scroll')?.scrollTo(0, top);
}
tabs.addEventListener('keydown', (e) => {
  const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? 2 : 0;
  if (!by) return;
  const all: Tab[] = ['impact', 'risk', 'health'];
  openTab(all[(all.indexOf(tab) + by) % 3]!);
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
  show({ impact: null, title: t('risk.title', { base: r.base }), items: r.items, removed: r.changed.filter((c) => c.change === 'removed').map((c) => c.id), broken: r.broken }, true);
}
function renderRisk(): void {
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
      const reached = r.items.filter((i) => i.depth > 0 && allowed(i));
      if (reached.length) parts.push(heading(t('impact.direct'), 'h2', reached.filter((i) => i.depth === 1).length), ...long(reached.filter((i) => i.depth === 1).map((i) => row(i.id, () => goTo(i.id), tag(i.certain))), 20));
      const far = reached.filter((i) => i.depth > 1);
      if (far.length) parts.push(heading(t('impact.indirect'), 'h3', far.length), ...long(far.map((i) => row(i.id, () => goTo(i.id), tag(i.certain))), 20));
      parts.push(h('p', { class: 'note' }, t('risk.note')));
    }
  }
  side.replaceChildren(
    h('div', { class: 'base' }, h('label', {}, t('risk.base'), base), flat('refresh', t('risk.refresh'), () => void loadRisk(true)), r && r !== 'error' && r.items.length > 0 && flat('fit', t('risk.show'), () => (lightRisk(r), map.reveal(r.items.filter(allowed).map((i) => i.id))))),
    riskBusy ? h('progress', { 'aria-label': t('risk.loading') }) : h('div', { class: 'gap' }),
    h('div', { class: 'scroll' }, parts),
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
function renderHealth(): void {
  const parts: (HTMLElement | null)[] = [], count = (n: string): HTMLElement => h('span', { class: 'tag' }, n);
  const sect = (key: Key, n: number | null, ...body: (HTMLElement | null)[]): void => void parts.push(h('h3', { class: 'sect' }, t(key), h('span', {}, n === null ? '' : num(n))), ...body);
  const note = (key: Key): HTMLElement => h('p', { class: 'note' }, t(key));
  if (unusedNow === null) sect('health.unused', null, h('progress', { 'aria-label': t('risk.loading') }));
  else if (unusedNow === 'error') sect('health.unused', null, note('health.error'));
  else sect('health.unused', unusedNow.length, note(unusedNow.length ? 'health.unused.note' : 'health.unused.none'), ...long(unusedNow.filter((u) => graph.has(u.id)).map((u) => {
    const el = row(u.id, () => goTo(u.id), count(t('health.unused.lines', { n: u.lines })));
    el.children[1]!.className = 'wrap';
    el.children[1]!.textContent = `${t(`health.why.${u.why}`)} · ${place(u.id)}`;
    return el;
  }), 20));
  const loops = cycles(graph);
  sect('health.cycles', loops.length, loops.length ? null : note('health.cycles.none'), ...long(loops.map((c) => {
    const edges = c.loop.flatMap((f, i) => graph.uses(f).filter((e) => e.kind === 'import' && e.to === c.loop[(i + 1) % c.loop.length]));
    const el = h('button', { class: 'row', onclick: () => {
      select(null);
      map.select(c.loop[0]!, { type: 'path', ids: c.loop, edges });
      map.reveal(c.loop);
    } }, h('b', {}, c.loop.map(nameOf).join(' → ')), h('small', {}, t('health.cycles.n', { n: c.files.length })));
    el.title = c.loop.join('\n');
    return el;
  }), 20));
  const heavy = [...graph.symbols.values()].filter((s) => (s.complexity ?? 0) >= 10).sort((a, b) => b.complexity! - a.complexity!);
  sect('health.complex', heavy.length, note('health.complex.note'), ...long(heavy.map((s) => row(s.id, () => goTo(s.id), count(num(s.complexity!)))), 10));
  if (!hasTests()) sect('health.untested', null, note('health.untested.noTests'));
  else {
    const bare = [...graph.symbols.values()].filter((s) => callable(s) && !isTest(s.file) && !tested().has(s.id)).sort((a, b) => (b.complexity ?? 0) - (a.complexity ?? 0));
    sect('health.untested', bare.length, note(bare.length ? 'health.untested.note' : 'health.untested.none'), ...long(bare.map((s) => row(s.id, () => goTo(s.id), count(t('panel.complexity', { n: s.complexity ?? 1 })))), 10));
  }
  side.replaceChildren(h('div', { class: 'scroll' }, parts));
}

function renderImpact(): void {
  const parts: (HTMLElement | null)[] = [];
  if (!shown) parts.push(h('p', { class: 'empty' }, t('impact.empty')));
  else {
    const { removed, impact, broken } = shown, items = shown.items.filter(allowed), cut = shown.items.length - items.length;
    const maybe = items.filter((i) => !i.certain).length;
    parts.push(h('div', { class: 'sum' }, h('strong', {}, shown.title), h('span', { class: 'muted' }, impact ? summary(impact) : t('impact.summary', { changed: items.filter((i) => i.depth === 0).length, n: items.filter((i) => i.depth > 0).length }), maybe ? ` (${t('impact.possible', { n: maybe })})` : ''), cut > 0 && h('p', { class: 'muted' }, t('impact.filtered', { n: cut }))));
    parts.push(...brokenRows(broken));
    const group = (key: Key, cls: string, list: ImpactItem[], gone: string[] = []): void => {
      if (!list.length && !gone.length) return;
      parts.push(h('div', { class: 'group' }, h('i', { class: 'dot ' + cls }), t(key), h('span', {}, num(list.length + gone.length))));
      const change = new Map(impact?.changed.map((c) => [c.id, c.change]));
      parts.push(
        ...long([
          ...list.map((i) => row(i.id, () => goTo(i.id), !graph.has(i.id) ? h('span', { class: 'tag' }, t('impact.gone')) : i.depth === 0 && change.get(i.id) === 'added' ? h('span', { class: 'tag' }, t('impact.added')) : tag(i.certain))),
          ...gone.map((id) => row(id, () => goTo(fileOf(id)), h('span', { class: 'tag' }, t('impact.removed')))),
        ], 30),
      );
    };
    group('impact.changed', '', items.filter((i) => i.depth === 0), removed);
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
let layer: Layer = settings.layer, churnNow: Record<string, number> | null = null;
const layerPick = h('select', { 'aria-label': t('layer.label'), onchange: () => setLayer(layerPick.value as Layer) }, (['none', 'churn', 'complexity', 'tests'] as const).map((v) => h('option', { value: v }, t(`layer.${v}`))));
const layerKey = h('div', { class: 'keys' });
$('layers').append(h('label', {}, t('layer.label'), layerPick), layerKey);
function setLayer(next: Layer): void {
  layer = next;
  layerPick.value = next;
  paintLayer();
  if (next === 'churn' && !churnNow && graph.results.size) {
    const g = graph;
    void bridge.invoke('query', 'churn').then((r) => {
      if (g !== graph) return;
      churnNow = 'ok' in r ? r.ok : {};
      paintLayer();
    });
  }
}
function paintLayer(): void {
  map.setLayer(painter(layer, graph, (n) => map.color(n), tested, churnNow ?? {}));
  const swatch = (cls: string, key: Key, n = 0): HTMLElement => h('span', {}, h('i', { class: cls }), t(key, { n }));
  const most = Math.max(0, ...Object.values(churnNow ?? {}));
  layerKey.replaceChildren(...(layer === 'none' ? [] : layer === 'churn' ? (churnNow && !most ? [h('span', {}, t('layer.churn.empty'))] : [swatch('churn low', 'layer.churn.low'), swatch('churn', 'layer.churn.high', most)]) : layer === 'complexity' ? [swatch('complexity low', 'layer.complexity.low'), swatch('complexity', 'layer.complexity.high')] : hasTests() ? [swatch('tested', 'layer.tests.yes'), swatch('tested low', 'layer.tests.maybe'), swatch('untested', 'layer.tests.no')] : [h('span', {}, t('health.untested.noTests'))]));
}

/** `dosya`, `dosya:satır` ya da `dosya#ad`. */
function goPlace(place: string): void {
  const m = /^(.*):(\d+)$/.exec(place), file = m ? m[1]! : place, line = Number(m?.[2]);
  const inside = m ? (graph.results.get(file)?.symbols ?? []).filter((s) => s.line <= line && s.endLine >= line).sort((a, b) => a.endLine - a.line - (b.endLine - b.line))[0]?.id : undefined;
  const id = graph.has(place) ? place : (inside ?? (graph.has(file) ? file : search(graph, place)[0]));
  if (id) goTo(id);
}

// ---- olaylar ----
const shape = (f: { symbols: { id: string; line: number; endLine: number }[] } | undefined): string => f?.symbols.map((s) => `${s.id}:${s.endLine - s.line}`).join('|') ?? '-';

let refreshTimer = 0;
function onEvent(e: AppEvent): void {
  switch (e.type) {
    case 'opening':
      repo = { path: e.path, name: e.name };
      repoButton.firstElementChild!.textContent = e.name;
      stopPath();
      trail = [];
      at = -1;
      testedCache = churnNow = riskNow = unusedNow = null;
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
      impacts = e.impacts;
      shown = null;
      map.light([], false);
      select(null);
      map.rebuild(false);
      setLayer(layer);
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
      if (moved) map.rebuild(true);
      if (layer !== 'none') paintLayer();
      if (e.impact) {
        impacts = [e.impact, ...impacts].slice(0, 200);
        showImpact(e.impact, true);
        say(summary(e.impact));
      }
      if (selected && panel.querySelector('.step') === null) {
        const top = panel.querySelector('.scroll')?.scrollTop ?? 0;
        select(selected, false);
        panel.querySelector('.scroll')?.scrollTo(0, top);
      }
      renderStatus();
      map.refresh();
      // Açık sekme kayıtlar durulunca kendini yeniler.
      clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => (tab === 'risk' ? void loadRisk(false) : tab === 'health' && void loadHealth()), 700);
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
    case 'goto':
      goPlace(e.place);
      break;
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
  select(b.id);
  map.ensure(b.id);
  const { by, uses } = linksOf(b.id);
  say(t('say.links', { kind: kindOf(b.id), name: title(b.id), by: by.length, uses: uses.length }));
};
map.onPick = (b) => {
  if (pathFrom) return b && b.kind !== 'folder' ? findPath(pathFrom, b.id) : undefined;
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
  } else if (e.key === 'F1' || (e.ctrlKey && e.key === ',')) {
    e.preventDefault();
    openSettings(e.key === 'F1' ? t('settings.group.keys') : '');
  } else if (settingsOpen()) return;
  else if (e.ctrlKey && '123'.includes(e.key)) {
    e.preventDefault();
    openTab((['impact', 'risk', 'health'] as const)[Number(e.key) - 1]!);
    tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    travel(e.key === 'ArrowLeft' ? -1 : 1);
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
    else if (selected) select(null);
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
(window as unknown as { __fnatlas: unknown }).__fnatlas = { map, graph: () => graph, shown: () => shown, selected: () => selected, select, goTo, findPath, whatIf };
