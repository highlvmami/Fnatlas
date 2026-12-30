import type { FlowReport, FlowStep, Place, Route } from '@fnatlas/core/flow';
import type { Graph } from '@fnatlas/core/graph';
import { fileOf, type Edge } from '@fnatlas/core/model';
import { h, icon } from './dom.ts';
import { fold } from './fold.ts';
import { num, t, type Key } from './i18n.ts';

type El = HTMLElement | null;
interface Deps {
  graph: () => Graph;
  panel: HTMLElement;
  row: (id: string, onclick: () => void, ...extra: El[]) => HTMLElement;
  tag: (certain: boolean) => El;
  flat: (name: Parameters<typeof icon>[0], label: string, onclick: () => void) => HTMLButtonElement;
  long: (items: HTMLElement[], step?: number) => HTMLElement[];
  goTo: (id: string) => void;
  title: (id: string) => string;
  place: (id: string) => string;
  /** Olası sonuçlar ayarlardan gizlenmiş olabilir. */
  allowed: (certain: boolean) => boolean;
  close: () => void;
  again: () => void;
  light: (ids: string[], edges: Edge[]) => void;
}
export interface FlowTab {
  render: (side: HTMLElement) => void;
  showRoute: (key: string, button?: number, table?: string) => void;
  showTable: (name: string, column?: string) => void;
  /** Kod bir adresin işleyicisiyse adresi */
  routeOf: (id: string) => string | null;
  open: () => boolean;
  closed: () => void;
  refresh: () => void;
}
const VIEWS = ['api', 'tables', 'alerts', 'env'] as const;
const KINDS = ['unguarded', 'missing', 'loop', 'uncalled'] as const;

/** "Yollar" sekmesi: API adresleri, tablolar, uyarılar ve ortam değişkenleri. */
export function flowTab(d: Deps): FlowTab {
  let view: (typeof VIEWS)[number] = 'api', filter = '';
  let current: (() => void) | null = null;
  const report = (): FlowReport => d.graph().flow().report();
  const line = (name: string, about: string, onclick: () => void, ...extra: El[]): HTMLElement => h('button', { class: 'row', onclick, title: `${name}\n${about}` }, h('b', {}, name), h('small', {}, about), ...extra);
  const at = (p: { id: string; line: number }): string => `${fileOf(p.id)}:${p.line}`;
  const mode = (m: string): HTMLElement => h('span', { class: 'tag mode ' + m }, t(`flow.${m}` as Key));
  const sect = (key: Key, n: number): HTMLElement => h('h3', { class: 'sect' }, t(key), h('span', {}, num(n)));
  const matches = (...texts: string[]): boolean => !filter || fold(texts.join(' ')).includes(fold(filter));
  const empty = (key: Key): HTMLElement => h('p', { class: 'note' }, t(key));

  /** Yer adı ve satırıyla bir kullanım */
  const use = (p: Place, ...extra: El[]): HTMLElement => {
    const el = d.row(p.id, () => d.goTo(p.id), ...extra, d.tag(p.certain));
    el.children[1]!.textContent = at(p);
    return el;
  };
  const routeRow = (r: Route): HTMLElement => line(r.key, [`${r.file}:${r.line}`, r.tables.length ? [...new Set(r.tables.map((x) => x.name))].join(', ') : ''].filter(Boolean).join(' · '), () => showRoute(r.key), d.tag(r.certain));

  function lists(): El[] {
    const r = report();
    if (view === 'api') {
      const list = r.routes.filter((x) => d.allowed(x.certain) && matches(x.key, x.file, ...x.tables.map((y) => y.name)));
      return r.routes.length ? (list.length ? d.long(list.map(routeRow)) : [empty('flow.noMatch')]) : [empty('flow.api.none')];
    }
    if (view === 'tables') {
      const list = r.tables.filter((x) => matches(x.name, ...x.columns));
      const count = (x: FlowReport['tables'][number], m: string): number => x.uses.filter((u) => u.mode === m).length;
      return r.tables.length ? (list.length ? d.long(list.map((x) => line(x.name, t('flow.tables.about', { read: count(x, 'read'), write: count(x, 'write'), columns: x.columns.length }), () => showTable(x.name)))) : [empty('flow.noMatch')]) : [empty('flow.tables.none')];
    }
    if (view === 'env') {
      const list = r.env.filter((x) => matches(x.name));
      return [empty('flow.env.note'), ...(list.length ? d.long(list.flatMap((x) => x.uses.map((u, i) => line(i ? '' : x.name, at(u), () => d.goTo(u.id))))) : [empty(r.env.length ? 'flow.noMatch' : 'flow.env.none')])];
    }
    const out: El[] = [];
    for (const k of KINDS) {
      const list = r.warnings.filter((w) => w.kind === k && d.allowed(w.certain) && matches(w.what, w.id));
      if (!list.length) continue;
      out.push(sect(`flow.alert.${k}`, list.length), empty(`flow.alert.${k}.note`), ...d.long(list.map((w) => line(k === 'loop' ? d.title(w.id) : w.what, k === 'loop' ? `${w.what} · ${at(w)}` : at(w), () => (k === 'unguarded' || k === 'uncalled' ? showRoute(w.what) : d.goTo(w.id)), d.tag(w.certain))), 20));
    }
    return out.length ? out : [empty('flow.alerts.none')];
  }

  function render(side: HTMLElement): void {
    const typing = side.contains(document.activeElement) && document.activeElement!.matches('input');
    const alerts = report().warnings.filter((w) => d.allowed(w.certain)).length;
    const input = h('input', { type: 'text', value: filter, placeholder: t('flow.filter'), 'aria-label': t('flow.filter'), spellcheck: false, oninput: () => { filter = input.value.trim(); body.replaceChildren(...lists().filter((x) => x !== null)); } });
    const body = h('div', { class: 'scroll' }, lists());
    side.replaceChildren(
      h('div', { class: 'seg', role: 'group', 'aria-label': t('tab.flow') }, VIEWS.map((v) => h('button', { 'aria-pressed': String(v === view), onclick: () => ((view = v), (filter = ''), d.again()) }, t(`flow.${v}`), v === 'alerts' && alerts > 0 ? h('span', {}, num(alerts)) : null))),
      h('div', { class: 'base' }, input),
      body,
    );
    if (typing) (input.focus(), input.setSelectionRange(filter.length, filter.length));
  }

  // ---- sağ panel ----
  const head = (title: string, about: string, ...extra: El[]): HTMLElement => h('div', { class: 'head' }, h('div', { class: 'line' }, h('h2', {}, title), d.flat('close', t('panel.close'), d.close)), h('p', {}, about), ...extra);
  function open(again: () => void, ...children: HTMLElement[]): void {
    const top = d.panel.dataset.flow === children[0]!.textContent ? (d.panel.querySelector('.scroll')?.scrollTop ?? 0) : 0;
    d.panel.replaceChildren(...children);
    d.panel.dataset.flow = children[0]!.textContent ?? '';
    d.panel.hidden = false;
    d.panel.querySelector('.scroll')?.scrollTo(0, top);
    current = again;
  }
  const stepRow = (s: FlowStep): HTMLElement => {
    const el = h('button', { class: 'row', title: s.id ?? s.text, onclick: () => s.kind === 'table' ? showTable(s.text) : s.id && d.goTo(s.id) }, h('b', {}, s.text), h('small', {}, `${t(`flow.step.${s.kind}`)} · ${s.id ? `${fileOf(s.id)}:${s.line}` : ''}`), d.tag(s.certain));
    return h('div', { class: 'step s-' + s.kind }, el);
  };

  function showRoute(key: string, button?: number, table?: string): void {
    const g = d.graph(), r = report(), route = r.routes.find((x) => x.key === key);
    if (!route) return d.close();
    const steps = g.flow().path(key, button, table);
    const ids = [...new Set(steps.flatMap((s) => (s.id && g.has(s.id) ? [s.id] : [])))];
    const edges = ids.flatMap((id) => g.uses(id).filter((e) => e.kind !== 'import' && ids.includes(e.to)));
    const buttons = route.buttons.map((i) => ({ i, b: r.buttons[i]! })), alone = route.callers.filter((c) => !r.requests.some((q) => q.id === c.id && q.line === c.line && q.buttons.length));
    const tables = route.tables.filter((x) => d.allowed(x.certain));
    const warned = r.warnings.filter((w) => w.what === key && d.allowed(w.certain));
    open(() => showRoute(key, button, table),
      head(key, `${route.file}:${route.line}`, ...warned.map((w) => h('p', { class: 'warn' }, t(`flow.alert.${w.kind}`), ' ', d.tag(w.certain))), route.certain ? null : h('p', { class: 'muted' }, t('flow.route.unsure'))),
      h('div', { class: 'scroll' },
        steps.map(stepRow),
        sect('flow.buttons', buttons.length + alone.length),
        buttons.length + alone.length ? d.long([...buttons.map(({ i, b }) => line(b.label || b.event, `${b.event} · ${at(b)}`, () => showRoute(key, i, table))), ...alone.map((c) => use(c))], 12) : empty('flow.buttons.none'),
        sect('flow.tables', tables.length),
        tables.length ? d.long(tables.map((x) => line(x.name, `${d.title(x.id)} · ${at(x)}`, () => showRoute(key, button, x.name), h('span', { class: 'tags' }, mode(x.mode), d.tag(x.certain)))), 20) : empty('flow.route.noTables'),
      ),
    );
    // Panel açıldıktan sonra: harita kalan alana ortalansın.
    d.light(ids, edges);
  }

  function showTable(name: string, column?: string): void {
    const g = d.graph(), info = report().tables.find((x) => x.name === name);
    if (!info) return d.close();
    const uses = g.flow().column(name, column ?? null).filter((u) => d.allowed(u.certain));
    const routes = g.flow().routesTo([...new Set(uses.filter((u) => u.mode !== 'define').map((u) => u.id))]);
    const group = (m: 'write' | 'read' | 'define'): El[] => {
      const list = uses.filter((u) => u.mode === m);
      return list.length ? [sect(`flow.list.${m}`, list.length), ...d.long(list.map((u) => use(u)), 15)] : [];
    };
    open(() => showTable(name, column),
      head(column ? `${name}.${column}` : name, t(column ? 'flow.column.about' : 'flow.table.about'),
        info.columns.length ? h('div', { class: 'chips' }, info.columns.map((c) => h('button', { 'aria-pressed': String(c === column), onclick: () => showTable(name, c === column ? undefined : c) }, c))) : null),
      h('div', { class: 'scroll' }, group('write'), group('read'), group('define'),
        sect('flow.table.routes', routes.length), routes.length ? d.long(routes.map((r) => line(r.key, r.buttons.length ? t('flow.route.buttons', { n: r.buttons.length }) : `${r.file}:${r.line}`, () => showRoute(r.key, undefined, name))), 20) : empty('flow.table.noRoutes')),
    );
    d.light([...new Set([...uses.map((u) => u.id), ...routes.flatMap((r) => (r.handler ? [r.handler.id] : []))])].filter(g.has), []);
  }

  return {
    render, showRoute, showTable,
    routeOf: (id) => d.graph().flow().report().routes.find((r) => r.handler?.id === id)?.key ?? null,
    open: () => current !== null,
    closed: () => { current = null; delete d.panel.dataset.flow; },
    refresh: () => current?.(),
  };
}
