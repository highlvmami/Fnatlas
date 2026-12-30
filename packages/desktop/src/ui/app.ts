import { Graph } from '@fnatlas/core/graph';
import { fileOf, nameOf, type Edge, type Impact, type ImpactItem, type PathStep } from '@fnatlas/core/model';
import type { AppEvent, Bridge, Recent, Settings, UpdateState } from '../api.ts';
import { $, h, icon } from './dom.ts';
import { codeLines } from './highlight.ts';
import { clock, num, t, type Key } from './i18n.ts';
import { logo } from './logo.ts';
import { MapView } from './map.ts';
import { search } from './search.ts';

const bridge = (window as unknown as { fnatlas: Bridge }).fnatlas;

let graph = new Graph();
let settings: Settings;
let version = '';
let update: UpdateState = { state: 'idle' };
let repo: { path: string; name: string } | null = null;
let impacts: Impact[] = [];
/** Haritada yanan sonuç: gerçek bir kayıt ya da "değişse ne etkilenir?" denemesi. */
let shown: { impact: Impact | null; title: string; items: ImpactItem[]; removed: string[] } | null = null;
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
const impactButton = flat('history', t('top.impact'), () => {
  left.hidden = !left.hidden;
  impactButton.setAttribute('aria-pressed', String(!left.hidden));
}, { 'aria-pressed': 'true' });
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
        if (own.has(o)) continue;
        const have = best.get(o);
        if (!have || (e.certain && !have.certain)) best.set(o, e);
      }
    return [...best.values()].sort((a, b) => Number(b.certain) - Number(a.certain) || (far(a) < far(b) ? -1 : 1));
  };
  return { by: gather((x) => graph.usedBy(x), (e) => e.from), uses: gather((x) => graph.uses(x), (e) => e.to) };
}

function select(id: string | null): void {
  selected = id !== null && (graph.has(id) || map.layout.byId.has(id)) ? id : null;
  if (!selected) {
    panel.hidden = true;
    map.select(null, { type: 'none' });
    return;
  }
  const { by, uses } = linksOf(selected);
  map.select(selected, { type: 'links', edges: [...by, ...uses] });
  void renderPanel(selected, by, uses);
}
function goTo(id: string): void {
  select(id);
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
  if (!(await bridge.invoke('openInEditor', file, line))) hint(t('panel.noEditor'), 4000);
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
      h('div', { class: 'acts' },
        file && h('button', { class: 'btn', onclick: () => void openEditor(file, s?.line ?? 1) }, icon('external'), t('panel.open')),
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
function show(next: typeof shown, animate: boolean): void {
  shown = next;
  map.light(next?.items ?? [], animate);
  renderImpact();
}
function showImpact(i: Impact, animate: boolean): void {
  show({ impact: i, title: i.files.map((f) => nameOf(f)).slice(0, 3).join(', ') + (i.files.length > 3 ? ` +${i.files.length - 3}` : ''), items: i.items, removed: i.changed.filter((c) => c.change === 'removed').map((c) => c.id) }, animate);
}
function whatIf(id: string): void {
  const seeds = id.includes('#') ? [id] : [id, ...(graph.results.get(id)?.symbols.map((s) => s.id) ?? [])];
  const items = graph.impact(seeds);
  left.hidden = false;
  show({ impact: null, title: t('impact.whatIf', { name: title(id) }), items, removed: [] }, true);
  map.select(id, { type: 'none' });
  map.reveal(items.map((i) => i.id));
}
const summary = (i: Impact): string => {
  const n = i.items.filter((x) => x.depth > 0).length;
  return n ? t('impact.summary', { changed: i.changed.length, n }) : t('impact.none');
};
function renderImpact(): void {
  const parts: (HTMLElement | null)[] = [];
  if (!shown) parts.push(h('p', { class: 'empty' }, t('impact.empty')));
  else {
    const { items, removed, impact } = shown;
    const maybe = items.filter((i) => !i.certain).length;
    parts.push(h('div', { class: 'sum' }, h('strong', {}, shown.title), h('span', { class: 'muted' }, impact ? summary(impact) : t('impact.summary', { changed: items.filter((i) => i.depth === 0).length, n: items.filter((i) => i.depth > 0).length }), maybe ? ` (${t('impact.possible', { n: maybe })})` : '')));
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
  }
  let clear: HTMLButtonElement;
  left.replaceChildren(
    h('div', { class: 'bar' }, h('h2', {}, t('impact.title')), h('span', {}, shown && flat('fit', t('map.fit'), () => map.reveal(shown!.items.map((i) => i.id))), shown && flat('close', t('impact.clear'), () => show(null, false)))),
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
          h('span', {}, t('status.ready', { files: graph.results.size, symbols: graph.symbols.size, edges: all.length }), ` (${t('status.possible', { n: all.filter((e) => !e.certain).length })})`),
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
function openSettings(): void {
  const d = $<HTMLDialogElement>('settings');
  const save = (patch: Partial<Settings>): void => void bridge.invoke('saveSettings', { ...settings, ...patch });
  const pick = <K extends 'theme' | 'motion'>(key: K, values: Settings[K][], help?: Key): HTMLElement =>
    h('label', { class: 'set' }, h('span', {}, t(`settings.${key}`)), h('select', { onchange: (e: Event) => save({ [key]: (e.target as HTMLSelectElement).value }) }, values.map((v) => h('option', { value: v, selected: settings[key] === v }, t(`settings.${key}.${v}` as Key)))), help && h('small', {}, t(help)));
  const area = h('textarea', { value: settings.exclude.join('\n'), spellcheck: false, 'aria-label': t('settings.exclude') });
  d.replaceChildren(
    h('header', {}, h('h2', {}, t('settings.title')), flat('close', t('panel.close'), () => d.close())),
    pick('theme', ['system', 'light', 'dark']),
    pick('motion', ['system', 'on', 'off'], 'settings.motion.help'),
    h('div', { class: 'set' }, h('span', {}, t('settings.exclude')), h('button', { class: 'btn', onclick: () => save({ exclude: area.value.split('\n').map((x) => x.trim()).filter(Boolean) }) }, t('settings.save')), h('small', {}, t('settings.exclude.help')), area),
    h('label', { class: 'set' }, h('span', {}, t('settings.updates')), h('input', { type: 'checkbox', checked: settings.checkUpdates, onchange: (e: Event) => save({ checkUpdates: (e.target as HTMLInputElement).checked }) }), h('small', {}, t('settings.updates.help'))),
    h('div', { class: 'set' }, h('span', {}, t('settings.version', { v: version })), h('button', { class: 'btn', onclick: () => void bridge.invoke('checkUpdate') }, t('settings.updates.now')), h('small', { id: 'updateText' }, updateText()), h('button', { class: 'text', onclick: () => void bridge.invoke('openReleases') }, t('update.releases'))),
  );
  d.showModal();
}

// ---- olaylar ----
const shape = (f: { symbols: { id: string; line: number; endLine: number }[] } | undefined): string => f?.symbols.map((s) => `${s.id}:${s.endLine - s.line}`).join('|') ?? '-';

function onEvent(e: AppEvent): void {
  switch (e.type) {
    case 'opening':
      repo = { path: e.path, name: e.name };
      repoButton.firstElementChild!.textContent = e.name;
      stopPath();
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
      renderImpact();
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
      if (moved) map.rebuild(true);
      if (e.impact) {
        impacts = [e.impact, ...impacts].slice(0, 200);
        showImpact(e.impact, true);
        say(summary(e.impact));
      }
      if (selected && panel.querySelector('.step') === null) {
        const top = panel.querySelector('.scroll')?.scrollTop ?? 0;
        select(selected);
        panel.querySelector('.scroll')?.scrollTo(0, top);
      }
      renderStatus();
      map.refresh();
      break;
    }
    case 'failed':
      failed(e.message);
      break;
    case 'update':
      update = e.update;
      renderUpdate();
      break;
    case 'settings':
      settings = e.settings;
      applySettings();
  }
}
bridge.on(onEvent);
map.onPick = (b) => {
  if (pathFrom) return b && b.kind !== 'folder' ? findPath(pathFrom, b.id) : undefined;
  select(b?.id ?? null);
};

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && (e.key === 'k' || e.key === 'f' || e.key === 'p')) {
    e.preventDefault();
    input.focus();
    input.select();
  } else if (e.ctrlKey && e.key === 'o') {
    e.preventDefault();
    void bridge.invoke('pickFolder');
  } else if (e.key === 'Escape' && !$<HTMLDialogElement>('settings').open) {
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

const start = await bridge.invoke('init');
({ version, settings, update } = start);
applySettings();
renderImpact();
renderUpdate();
if (!repo) welcome(start.recents);
// Uçtan uca test ve hız ölçümü için salt okunur erişim.
(window as unknown as { __fnatlas: unknown }).__fnatlas = { map, graph: () => graph, shown: () => shown, select, goTo, findPath, whatIf };
