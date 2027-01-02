import type { Note, Notebook, Tour } from '../api.ts';
import { h, icon } from './dom.ts';
import { num, t } from './i18n.ts';

type El = HTMLElement | null;
interface Deps {
  /** Notun yazılacağı yer. */
  stage: HTMLElement;
  has: (id: string) => boolean;
  selected: () => string | null;
  title: (id: string) => string;
  row: (id: string, onclick: () => void, ...extra: El[]) => HTMLElement;
  flat: (name: Parameters<typeof icon>[0], label: string, onclick: () => void, extra?: Record<string, unknown>) => HTMLButtonElement;
  long: (items: HTMLElement[], step?: number) => HTMLElement[];
  goTo: (id: string) => void;
  hint: (text: string, ms: number) => void;
  say: (text: string) => void;
  repo: () => string;
  moves: () => Notebook['moves'];
  setMoves: (m: Notebook['moves']) => void;
  /** Liste yeniden çizilsin. */
  again: () => void;
  /** Notlar değişti: harita işaretleri yenilensin ve saklansın. */
  changed: () => void;
}
export interface Notes {
  render: (side: HTMLElement) => void;
  /** Yan paneldeki not alanı. */
  box: (id: string) => HTMLElement;
  load: (b: Partial<Notebook> | null) => void;
  notes: () => Record<string, Note>;
  tours: () => Tour[];
  text: () => string;
  merge: (text: string) => boolean;
  playing: () => boolean;
  step: (by: number) => void;
  stop: () => void;
}

const MAX_TEXT = 20_000;
/** Dosyadan ya da veritabanından gelen veri; biçimi tutmayan parçalar atlanır. */
export function cleanBook(raw: unknown): Notebook {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const entries = (v: unknown): [string, unknown][] => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : []);
  const text = (v: unknown): string => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
  const notes: Record<string, Note> = {}, moves: Notebook['moves'] = {};
  for (const [id, v] of entries(b.notes)) {
    const n = v as Partial<Note> | null, tags = Array.isArray(n?.tags) ? n.tags.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim().slice(0, 40)).slice(0, 20) : [];
    if (id !== '__proto__' && (text(n?.text) || tags.length)) notes[id] = { text: text(n?.text), tags };
  }
  for (const [id, v] of entries(b.moves)) if (id !== '__proto__' && Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(x) && x >= 0 && x < 1e6)) moves[id] = [v[0], v[1]];
  const tours = (Array.isArray(b.tours) ? b.tours : []).flatMap((x: Partial<Tour> | null): Tour[] => {
    const stops = Array.isArray(x?.stops) ? x.stops.flatMap((s) => (typeof s?.id === 'string' ? [{ id: s.id, text: text(s.text) }] : [])) : [];
    return typeof x?.name === 'string' ? [{ name: x.name.slice(0, 200), stops }] : [];
  });
  return { notes, tours, moves };
}

export function notesTab(d: Deps): Notes {
  let notes: Record<string, Note> = {}, tours: Tour[] = [], filter: string | null = null, editing: Tour | null = null, playing: { tour: Tour; at: number } | null = null;
  const card = h('section', { id: 'tour', hidden: true, 'aria-label': t('tour.playing') });
  d.stage.append(card);
  const gone = (id: string): El => (d.has(id) ? null : h('span', { class: 'tag' }, t('impact.gone')));
  const button = (label: string, onclick: () => void, cls = 'btn', extra: Record<string, unknown> = {}): HTMLButtonElement => h('button', { class: cls, onclick, ...extra }, label);

  // ---- oynatma ----
  function play(tour: Tour, at = 0): void {
    if (!tour.stops.length) return;
    playing = { tour, at };
    renderCard(true);
  }
  function renderCard(go: boolean): void {
    card.hidden = !playing;
    if (!playing) return;
    const { tour, at } = playing, s = tour.stops[at]!, here = d.has(s.id);
    if (go && here) d.goTo(s.id);
    const last = at === tour.stops.length - 1, focus = card.contains(document.activeElement);
    const next = button(t(last ? 'tour.finish' : 'tour.next'), () => (last ? stop() : step(1)), 'btn main');
    card.replaceChildren(
      h('div', { class: 'bar' }, h('h2', {}, tour.name), h('span', { class: 'muted' }, t('tour.at', { n: at + 1, all: tour.stops.length })), d.flat('close', t('tour.stop'), stop)),
      h('strong', {}, d.title(s.id)),
      h('p', {}, !here ? t('tour.gone') : s.text || notes[s.id]?.text || ''),
      h('div', { class: 'acts' }, button(t('tour.back'), () => step(-1), 'btn', { disabled: at === 0 }), next),
    );
    if (focus || go) next.focus({ preventScroll: true });
    d.say(`${t('tour.at', { n: at + 1, all: tour.stops.length })}. ${d.title(s.id)}. ${s.text}`);
  }
  function step(by: number): void {
    if (!playing || !playing.tour.stops[playing.at + by]) return;
    playing.at += by;
    renderCard(true);
  }
  function stop(): void {
    playing = null;
    renderCard(false);
  }

  // ---- dosya ----
  const text = (): string => JSON.stringify({ fnatlas: 1, notes, tours, moves: d.moves() }, null, 2);
  function merge(raw: string): boolean {
    let b: unknown;
    try {
      b = JSON.parse(raw);
    } catch {
      return false;
    }
    if (!b || typeof b !== 'object' || !('fnatlas' in b)) return false;
    const clean = cleanBook(b);
    notes = { ...notes, ...clean.notes };
    const names = new Set(clean.tours.map((x) => x.name));
    tours = [...tours.filter((x) => !names.has(x.name)), ...clean.tours];
    editing = null;
    stop();
    d.setMoves({ ...d.moves(), ...clean.moves });
    d.changed();
    d.again();
    return true;
  }
  function save(): void {
    const url = URL.createObjectURL(new Blob([text()], { type: 'application/json' }));
    h('a', { href: url, download: `${d.repo()}-fnatlas.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => {
    const f = file.files?.[0];
    file.value = '';
    if (f) void f.text().then((x) => d.hint(t(merge(x) ? 'notes.imported' : 'notes.badFile'), 5000));
  } });

  // ---- liste ----
  const area = (value: string, label: string, set: (v: string) => void, rows = 2): HTMLTextAreaElement => {
    const a = h('textarea', { value, rows, 'aria-label': label, placeholder: label, maxLength: MAX_TEXT, oninput: () => (set(a.value), d.changed()) });
    return a;
  };
  function editor(tour: Tour): El[] {
    const name = h('input', { type: 'text', value: tour.name, 'aria-label': t('tour.name'), maxLength: 200, oninput: () => ((tour.name = name.value), d.changed()) });
    const change = (f: () => void) => () => (f(), d.changed(), d.again());
    const here = d.selected();
    return [
      h('div', { class: 'pad' }, name, h('div', { class: 'acts' },
        button(t('tour.add'), change(() => here && tour.stops.push({ id: here, text: '' })), 'btn main', { disabled: !here, title: here ? d.title(here) : t('tour.pick') }),
        button(t('tour.play'), () => play(tour), 'btn', { disabled: !tour.stops.length }),
        button(t('tour.done'), () => ((editing = null), d.again())))),
      tour.stops.length ? null : h('p', { class: 'note' }, t('tour.pick')),
      ...tour.stops.map((s, i) => h('div', { class: 'stop' },
        h('div', { class: 'line' }, h('span', { class: 'n' }, String(i + 1)), d.row(s.id, () => d.goTo(s.id), gone(s.id)),
          d.flat('up', t('tour.up'), change(() => i && tour.stops.splice(i - 1, 0, ...tour.stops.splice(i, 1))), { disabled: !i }),
          d.flat('close', t('tour.remove'), change(() => tour.stops.splice(i, 1)))),
        area(s.text, t('tour.text'), (v) => (s.text = v)))),
      h('div', { class: 'run' }, button(t('tour.delete'), change(() => ((tours = tours.filter((x) => x !== tour)), (editing = null), playing?.tour === tour && stop())), 'text')),
    ];
  }
  function render(side: HTMLElement): void {
    const tags = new Map<string, number>();
    for (const n of Object.values(notes)) for (const x of n.tags) tags.set(x, (tags.get(x) ?? 0) + 1);
    if (filter && !tags.has(filter)) filter = null;
    const list = Object.entries(notes).filter(([, n]) => !filter || n.tags.includes(filter)).sort(([a], [b]) => a.localeCompare(b));
    const body: El[] = editing ? editor(editing) : [
      h('h3', { class: 'sect' }, t('notes.list'), h('span', {}, num(list.length))),
      tags.size ? h('div', { class: 'chips pad' }, [...tags].sort(([a], [b]) => a.localeCompare(b)).map(([x, n]) => h('button', { 'aria-pressed': String(filter === x), onclick: () => ((filter = filter === x ? null : x), d.again()) }, `${x} ${n}`))) : null,
      ...(list.length ? d.long(list.map(([id, n]) => {
        const el = d.row(id, () => d.goTo(id), d.has(id) ? (n.tags.length ? h('span', { class: 'tag' }, n.tags.slice(0, 2).join(', ')) : null) : gone(id)), small = el.children[1]!;
        if (n.text) (small.textContent = n.text), (small.className = 'wrap cut');
        // Yeri kaybolan nota haritadan ulaşılamaz; buradan silinebilsin.
        return d.has(id) ? el : h('div', { class: 'item' }, el, d.flat('close', t('notes.delete'), () => (delete notes[id], d.changed(), d.again()), { class: 'flat why' }));
      })) : [h('p', { class: 'note' }, t('notes.none'))]),
      h('h3', { class: 'sect' }, t('tour.list'), h('span', {}, num(tours.length))),
      tours.length ? null : h('p', { class: 'note' }, t('tour.none')),
      ...tours.map((x) => h('div', { class: 'item' },
        h('button', { class: 'row', disabled: !x.stops.length, onclick: () => play(x) }, h('b', { class: 'plain' }, x.name || t('tour.new')), h('small', {}, t('tour.stops', { n: x.stops.length }))),
        d.flat('pen', t('tour.edit'), () => ((editing = x), d.again()), { class: 'flat why' }))),
      h('div', { class: 'run' }, button(t('tour.create'), () => {
        editing = { name: `${t('tour.new')} ${tours.length + 1}`, stops: [] };
        tours.push(editing);
        d.changed();
        d.again();
      })),
    ];
    side.replaceChildren(h('div', { class: 'scroll notes' },
      h('div', { class: 'bar' }, h('h2', {}, t(editing ? 'tour.edit' : 'notes.title')), d.flat('save', t('notes.export'), save), d.flat('load', t('notes.import'), () => file.click())),
      body, file));
  }

  function box(id: string): HTMLElement {
    const el = h('div', { class: 'notebox', hidden: !notes[id] });
    const put = (n: Note): void => {
      if (n.text.trim() || n.tags.length) notes[id] = n;
      else delete notes[id];
      d.changed();
    };
    const body = area(notes[id]?.text ?? '', t('notes.text'), (v) => put({ tags: notes[id]?.tags ?? [], text: v }), 3);
    const tags = h('input', { type: 'text', value: (notes[id]?.tags ?? []).join(', '), placeholder: t('notes.tags'), 'aria-label': t('notes.tags'), onchange: () =>
      put({ text: notes[id]?.text ?? body.value, tags: [...new Set(tags.value.split(',').map((x) => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 20) }) });
    el.append(body, tags);
    return el;
  }
  return {
    render, box, text, merge, step, stop,
    load(b) {
      ({ notes, tours } = cleanBook(b));
      filter = editing = null;
      stop();
    },
    notes: () => notes, tours: () => tours, playing: () => !!playing,
  };
}
