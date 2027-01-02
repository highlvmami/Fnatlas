import type { Graph } from '@fnatlas/core/graph';
import type { Edge, ImpactItem } from '@fnatlas/core/model';
import { Renderer, type Mark, type Palette, type Tint } from './gl.ts';
import { buildLayout, spotOf, type Box, type Layout, type Moves } from './layout.ts';

interface Link {
  a: Box;
  b: Box;
  count: number;
  certain: boolean;
}
export type MapMode = { type: 'none' } | { type: 'links'; edges: Edge[] } | { type: 'path'; ids: string[]; edges: Edge[] };

const open = (b: Box, z: number): boolean => b.children.length > 0 && Math.sqrt(b.w * b.h) * z > 115 && (b.kind !== 'file' || z > 0.38);
const GLYPH: Partial<Record<Box['kind'], string>> = { function: 'ƒ', method: 'ƒ', callback: '↪', class: 'C', type: 'T', member: 't', variable: 'v' };

export class MapView {
  layout: Layout = buildLayout([]);
  private readonly gl: Renderer;
  private readonly ctx: CanvasRenderingContext2D;
  private view = { x: 0, y: 0, z: 1 };
  private w = 1;
  private h = 1;
  private ratio = 1;
  private palette!: Palette;
  private css: Record<string, string> = {};
  private marks = new Map<number, Mark>();
  private containers = new Map<number, Mark>();
  private litAt = 0;
  private litUntil = 0;
  private selected: string | null = null;
  private hover: Box | null = null;
  private mode: MapMode = { type: 'none' };
  private overview: { key: string; links: Link[] } = { key: '', links: [] };
  private overviewAt = 0;
  private flight: { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; start: number; ms: number } | null = null;
  private raf = 0;
  private readonly widths = new Map<string, number>();
  private readonly canvas: HTMLCanvasElement;
  private readonly over: HTMLCanvasElement;
  private readonly graph: () => Graph;
  motion = true;
  /** Elle yerleştirilen kutular ve yerleştirme kipi. */
  moves: Moves = {};
  arranging = false;
  onMove: (b: Box, to: [number, number]) => void = () => {};
  private ghost: { box: Box; dx: number; dy: number } | null = null;
  /** Notlu yerler: yer → haritada yazacak etiketler. */
  private pins = new Map<string, string[]>();
  onPick: (b: Box | null) => void = () => {};
  onOpen: (b: Box) => void = () => {};
  /** Klavyeyle bir kutuya geçildi. */
  onStep: (b: Box) => void = () => {};
  /** Yalnızca kesin bağlantılar çizilsin. */
  certainOnly = false;
  private layer: ((b: Box) => Tint | null) | null = null;
  /** Hız ölçümü için. */
  onDrawn: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, over: HTMLCanvasElement, graph: () => Graph) {
    this.canvas = canvas;
    this.over = over;
    this.graph = graph;
    this.gl = new Renderer(canvas, () => this.redraw());
    this.ctx = over.getContext('2d')!;
    this.readTheme();
    new ResizeObserver(() => this.resize()).observe(over);
    this.resize();
    this.bind();
  }

  readTheme(): void {
    const s = getComputedStyle(document.documentElement);
    const get = (n: string): string => s.getPropertyValue('--' + n).trim();
    const rgb = (n: string): number[] => {
      const x = parseInt(get(n).slice(1), 16);
      return [(x >> 16) / 255, ((x >> 8) & 255) / 255, (x & 255) / 255];
    };
    this.palette = { bg: rgb('map-bg'), folder: rgb('map-folder'), folder2: rgb('map-folder2'), file: rgb('map-file'), symbol: rgb('map-symbol'), type: rgb('map-type'), line: rgb('map-line'), accent: rgb('select'), heat: [rgb('lit'), rgb('near'), rgb('far')] };
    this.css = Object.fromEntries(['ink', 'muted', 'link', 'select', 'lit-ink', 'near-ink', 'far-ink', 'map-bg', 'uses', 'used-by'].map((n) => [n, get(n)]));
    this.redraw();
  }
  private resize(): void {
    const ratio = Math.min(devicePixelRatio || 1, 2), r = this.over.getBoundingClientRect();
    if (r.width === this.w && r.height === this.h && ratio === this.ratio) return;
    this.ratio = ratio;
    const fresh = this.w <= 1;
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    for (const c of [this.canvas, this.over]) {
      c.width = Math.round(this.w * this.ratio);
      c.height = Math.round(this.h * this.ratio);
    }
    if (fresh && this.layout.boxes.length > 1) this.go(this.target(this.layout.root, 1.04), false);
    else this.draw(performance.now()); // boyut değişince boş kare görünmesin
  }

  // ---- veri ----
  rebuild(keepView: boolean): void {
    // Haritaya bakan kişi için sabit nokta: ekranın ortasındaki dosya.
    const anchor = keepView ? this.at(this.w / 2, this.h / 2, (b) => b.kind === 'file') : null;
    const old = anchor && { id: anchor.id, x: anchor.x, y: anchor.y };
    this.layout = buildLayout(this.graph().results.values(), this.moves);
    this.ghost = null;
    this.focus = null; // eski kutulara bakıyordu; seçim yenilenince geri kurulur
    this.gl.setBoxes(this.layout.boxes);
    this.overview.key = '';
    this.hover = null;
    const now = old && this.layout.byId.get(old.id);
    if (now) {
      this.view.x += now.x - old.x;
      this.view.y += now.y - old.y;
    }
    if (!keepView) this.fit(false);
    this.applyMarks();
  }
  /** Bağlantılar değişti, kutular aynı. */
  refresh(): void {
    this.overview.key = '';
    this.redraw();
  }
  /** Sembolün kutusu yoksa dosyasının kutusu. */
  boxOf(id: string): Box | null {
    return this.layout.byId.get(id) ?? this.layout.byId.get(id.split('#')[0]!) ?? null;
  }

  private items: ImpactItem[] = [];
  private focus: { near: Set<Box>; around: Set<Box> } | null = null;
  light(items: ImpactItem[], animate: boolean): void {
    this.items = items;
    this.litAt = performance.now();
    const last = Math.max(0, ...items.map((i) => Math.min(i.depth, 8)));
    this.litUntil = animate && this.motion ? this.litAt + last * 130 + 3500 : 0;
    if (!animate) this.litAt = -1e6;
    this.applyMarks();
  }
  private applyMarks(): void {
    this.marks = new Map();
    this.containers = new Map();
    for (const i of this.items) {
      const b = this.boxOf(i.id);
      if (!b) continue;
      const m: Mark = { heat: i.depth === 0 ? 1 : i.depth === 1 ? 2 : 3, certain: i.certain, delay: Math.min(i.depth, 8) * 0.13 };
      const stronger = (o: Mark | undefined): boolean => !o || m.heat < o.heat || (m.heat === o.heat && m.certain && !o.certain);
      if (stronger(this.marks.get(b.index))) this.marks.set(b.index, m);
      for (let p = b.parent; p?.parent; p = p.parent) if (stronger(this.containers.get(p.index))) this.containers.set(p.index, m);
    }
    const sel = new Set<number>();
    const s = this.selected ? this.boxOf(this.selected) : null;
    if (s) sel.add(s.index);
    if (this.mode.type === 'path') for (const id of this.mode.ids) sel.add(this.boxOf(id)?.index ?? -1);
    // Etki yanarken katman geri çekilir; iki renk dili birbirine karışmaz.
    const { layer } = this, soft = this.items.length ? 0.2 : 1;
    this.gl.setMarks(this.marks, this.containers, sel, (i) => {
      const c = layer?.(this.layout.boxes[i]!);
      return c ? [c[0], c[1], c[2], c[3] * soft] : null;
    });
    this.redraw();
  }
  setPins(pins: Map<string, string[]>): void {
    this.pins = pins;
    this.redraw();
  }
  /** Seçili dosya ya da klasörü klavyeyle kaydırır. */
  private nudge(dx: number, dy: number): void {
    let b = this.selected ? this.boxOf(this.selected) : null;
    while (b && b.kind !== 'file' && b.kind !== 'folder') b = b.parent;
    if (b?.parent) this.drop(b, dx, dy);
  }
  private drop(b: Box, dx: number, dy: number): void {
    const [x, y] = spotOf(b);
    this.onMove(b, [Math.max(0, Math.round(x + dx)), Math.max(0, Math.round(y + dy))]);
  }
  setLayer(f: ((b: Box) => Tint | null) | null): void {
    this.layer = f;
    this.applyMarks();
  }
  color(name: string): [number, number, number] {
    const x = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--' + name).trim().slice(1), 16);
    return [(x >> 16) / 255, ((x >> 8) & 255) / 255, (x & 255) / 255];
  }
  /** Yalnızca bu yerler belirgin kalır; null hepsini geri getirir. */
  setFocus(ids: Iterable<string> | null): void {
    this.focus = null;
    if (ids) {
      const near = new Set<Box>(), around = new Set<Box>();
      for (const id of ids) {
        const b = this.boxOf(id);
        if (!b) continue;
        near.add(b);
        for (let p = b.parent; p; p = p.parent) around.add(p);
      }
      this.focus = { near, around };
    }
    this.redraw();
  }
  get camera(): { x: number; y: number; z: number; w: number; h: number } {
    const v = this.flight?.to ?? this.view, r = this.layout.root;
    return { x: v.x + this.w / 2 / v.z, y: v.y + this.h / 2 / v.z, z: v.z, w: r.w, h: r.h };
  }
  /** Harita o zamankiyle aynı boydaysa kamerayı geri yükler. */
  restore(c: { x: number; y: number; z: number; w: number; h: number }): boolean {
    const r = this.layout.root;
    if (![c.x, c.y, c.z].every(Number.isFinite) || c.z <= 0 || Math.abs(c.w - r.w) > 1 || Math.abs(c.h - r.h) > 1) return false;
    this.resize();
    this.go({ x: c.x - this.w / 2 / c.z, y: c.y - this.h / 2 / c.z, z: c.z }, false);
    return true;
  }
  select(id: string | null, mode: MapMode): void {
    this.selected = id;
    this.mode = mode;
    this.applyMarks();
  }

  // ---- kamera ----
  private target(b: Box, margin = 1.35): { x: number; y: number; z: number } {
    const z = Math.min(this.w / (b.w * margin), this.h / (b.h * margin), 2.2);
    return { x: b.x + b.w / 2 - this.w / 2 / z, y: b.y + b.h / 2 - this.h / 2 / z, z };
  }
  fit(animate = true): void {
    this.resize();
    if (this.layout.boxes.length > 1) this.go(this.target(this.layout.root, 1.04), animate);
  }
  flyTo(id: string): void {
    this.resize(); // yan panel az önce açılmış olabilir
    const b = this.boxOf(id);
    if (!b) return;
    // Küçük bir kutuya uçarken çevresi de görünsün.
    const around = b.kind === 'folder' || b.kind === 'file' ? b : (b.parent ?? b);
    const t = this.target(around);
    if (around !== b) {
      t.z = Math.max(t.z, Math.min(1.5, (this.w * 0.6) / b.w));
      t.x = b.x + b.w / 2 - this.w / 2 / t.z;
      t.y = b.y + b.h / 2 - this.h / 2 / t.z;
    }
    this.go(t, true);
  }
  /** Verilen yerlerin hepsi ekranda değilse onları kapsayacak kadar uzaklaşır. */
  reveal(ids: string[]): void {
    this.resize();
    const bs = ids.map((i) => this.boxOf(i)).filter((b): b is Box => !!b);
    if (!bs.length) return;
    const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
    const box = { ...bs[0]!, x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
    this.go(this.target(box, 1.25), true);
  }
  private go(to: { x: number; y: number; z: number }, animate: boolean): void {
    if (!animate || !this.motion) {
      this.view = to;
      this.flight = null;
    } else this.flight = { from: { ...this.view }, to, start: performance.now(), ms: 520 };
    this.redraw();
  }
  zoom(factor: number, sx = this.w / 2, sy = this.h / 2): void {
    this.flight = null;
    const min = Math.min(this.w / (this.layout.root.w || 1), this.h / (this.layout.root.h || 1)) * 0.5;
    const z = Math.max(min, Math.min(4, this.view.z * factor));
    this.view.x += sx / this.view.z - sx / z;
    this.view.y += sy / this.view.z - sy / z;
    this.view.z = z;
    this.redraw();
  }
  pan(dx: number, dy: number): void {
    this.flight = null;
    const r = this.layout.root, z = this.view.z;
    this.view.x = Math.max(r.x - (this.w * 0.8) / z, Math.min(r.x + r.w - (this.w * 0.2) / z, this.view.x + dx / z));
    this.view.y = Math.max(r.y - (this.h * 0.8) / z, Math.min(r.y + r.h - (this.h * 0.2) / z, this.view.y + dy / z));
    this.redraw();
  }

  /** Kutu ekranda ve seçilebilir boydaysa yerinde kalır, değilse oraya gidilir. */
  ensure(id: string): void {
    this.resize();
    const b = this.boxOf(id);
    if (!b) return;
    const { x, y, z } = this.flight?.to ?? this.view;
    const px = (b.x - x) * z, py = (b.y - y) * z, pw = b.w * z, ph = b.h * z;
    const shown = !b.parent?.parent || open(b.parent, z);
    if (!shown || pw < 26 || ph < 14 || px < 0 || py < 0 || px + pw > this.w || py + ph > this.h) this.flyTo(id);
  }

  // ---- klavyeyle kutudan kutuya ----
  private neighbour(b: Box, dx: number, dy: number, among: Box[]): Box | null {
    let best: Box | null = null, cost = Infinity;
    for (const c of among) {
      if (c === b) continue;
      const along = dx ? (dx > 0 ? c.x - (b.x + b.w) : b.x - (c.x + c.w)) : dy > 0 ? c.y - (b.y + b.h) : b.y - (c.y + c.h);
      if (along < -1) continue;
      const off = dx ? Math.max(0, c.y - (b.y + b.h), b.y - (c.y + c.h)) * 4 + Math.abs(c.y - b.y) * 0.2 : Math.max(0, c.x - (b.x + b.w), b.x - (c.x + c.w)) * 4 + Math.abs(c.x - b.x) * 0.2;
      if (along + off < cost) (cost = along + off), (best = c);
    }
    return best;
  }
  /** Yan kutu yoksa üst kutunun yanındakine geçer ve onun en yakın içeriğine girer. */
  private beside(b: Box, dx: number, dy: number): Box | null {
    if (!b.parent) return null;
    const near = this.neighbour(b, dx, dy, b.parent.children);
    if (near) return near;
    const up = this.beside(b.parent, dx, dy);
    if (!up?.children.length) return up;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const far = (k: Box): number => Math.hypot(Math.max(k.x - cx, 0, cx - k.x - k.w), Math.max(k.y - cy, 0, cy - k.y - k.h));
    return up.children.reduce((m, k) => (far(k) < far(m) ? k : m));
  }
  private step(dx: number, dy: number): void {
    const now = this.selected ? this.boxOf(this.selected) : null;
    const to = now ? this.beside(now, dx, dy) : (this.at(this.w / 2, this.h / 2) ?? this.layout.root.children[0]);
    if (to) this.onStep(to);
  }
  private inward(way: 1 | -1): void {
    const now = this.selected ? this.boxOf(this.selected) : null;
    const to = way > 0 ? (now ?? this.layout.root).children.reduce<Box | null>((m, k) => (!m || k.y + k.x * 0.01 < m.y + m.x * 0.01 ? k : m), null) : now?.parent?.parent ? now.parent : null;
    if (to) this.onStep(to);
  }

  // ---- girdi ----
  private at(sx: number, sy: number, stop: (b: Box) => boolean = () => false): Box | null {
    const x = this.view.x + sx / this.view.z, y = this.view.y + sy / this.view.z;
    let b = this.layout.root, found: Box | null = null;
    for (;;) {
      const c = b.children.find((k) => x >= k.x && y >= k.y && x <= k.x + k.w && y <= k.y + k.h);
      if (!c) return found;
      found = c;
      if (stop(c) || !open(c, this.view.z)) return c;
      b = c;
    }
  }
  private bind(): void {
    const el = this.over;
    let drag: { x: number; y: number; moved: boolean; box?: Box | null } | null = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button > 1) return;
      el.setPointerCapture(e.pointerId);
      const grabbed = this.arranging && e.button === 0 ? this.at(e.offsetX, e.offsetY, (b) => b.kind === 'file') : null;
      drag = { x: e.clientX, y: e.clientY, moved: false, box: grabbed };
    });
    el.addEventListener('pointermove', (e) => {
      if (drag) {
        const dx = drag.x - e.clientX, dy = drag.y - e.clientY;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        if (drag.box) {
          drag.moved = true;
          el.classList.add('dragging');
          this.ghost = { box: drag.box, dx: -dx / this.view.z, dy: -dy / this.view.z };
          return this.redraw();
        }
        drag = { x: e.clientX, y: e.clientY, moved: true };
        el.classList.add('dragging');
        this.pan(dx, dy);
        return;
      }
      const b = this.at(e.offsetX, e.offsetY);
      if (b !== this.hover) {
        this.hover = b;
        el.style.cursor = b ? (this.arranging ? 'move' : 'pointer') : 'grab';
        this.redraw();
      }
    });
    const end = (e: PointerEvent): void => {
      el.classList.remove('dragging');
      const g = this.ghost;
      this.ghost = null;
      if (g) (e.type === 'pointerup' && this.drop(g.box, g.dx, g.dy), this.redraw());
      if (drag && !drag.moved && e.type === 'pointerup' && e.button === 0) this.onPick(this.at(e.offsetX, e.offsetY));
      drag = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', () => {
      if (this.hover) (this.hover = null), this.redraw();
    });
    el.addEventListener('dblclick', (e) => {
      const b = this.at(e.offsetX, e.offsetY);
      if (b) (this.flyTo(b.id), this.onOpen(b));
    });
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (e.shiftKey || (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey)) this.pan(e.deltaX || e.deltaY, 0);
        else this.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016) * (e.deltaMode === 1 ? 30 : 1)), e.offsetX, e.offsetY);
      },
      { passive: false },
    );
    el.addEventListener('keydown', (e) => {
      const step = 90;
      const go = (x: number, y: number) => () => (!e.shiftKey ? this.step(x, y) : this.arranging ? this.nudge(x * 24, y * 24) : this.pan(x * step, y * step));
      const keys: Record<string, () => void> = { ArrowLeft: go(-1, 0), ArrowRight: go(1, 0), ArrowUp: go(0, -1), ArrowDown: go(0, 1), Enter: () => this.inward(1), Backspace: () => this.inward(-1), '+': () => this.zoom(1.3), '=': () => this.zoom(1.3), '-': () => this.zoom(1 / 1.3), '0': () => this.fit() };
      const f = !e.ctrlKey && !e.altKey && keys[e.key];
      if (f) (e.preventDefault(), f());
    });
  }

  /** Haritanın görseli: ekrandaki yer ya da bütün harita, iki kat çözünürlükte. */
  picture(whole: boolean): Promise<Blob> {
    const { w, h, ratio, view, flight, motion, hover } = this, r = this.layout.root;
    this.flight = this.hover = null;
    this.motion = false;
    this.ratio = 2;
    if (whole) {
      this.w = 2000;
      this.h = Math.round(Math.max(700, Math.min(2000, (2000 * r.h) / r.w)));
      this.view = this.target(r, 1.03);
    }
    const all = [this.canvas, this.over];
    for (const c of all) (c.width = Math.round(this.w * 2)), (c.height = Math.round(this.h * 2));
    this.draw(performance.now());
    const out = document.createElement('canvas'), x = out.getContext('2d')!;
    out.width = this.canvas.width;
    out.height = this.canvas.height;
    x.fillStyle = this.css['map-bg']!;
    x.fillRect(0, 0, out.width, out.height);
    for (const c of all) x.drawImage(c, 0, 0);
    Object.assign(this, { w, h, ratio, view, flight, motion, hover });
    for (const c of all) (c.width = Math.round(w * ratio)), (c.height = Math.round(h * ratio));
    this.draw(performance.now());
    return new Promise((ok, no) => out.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png'));
  }

  // ---- çizim ----
  redraw(): void {
    this.raf ||= requestAnimationFrame((t) => {
      this.raf = 0;
      this.draw(t);
    });
  }
  private draw(now: number): void {
    if (this.flight) {
      const f = this.flight, t = Math.min(1, Math.max(0, (now - f.start) / f.ms)), e = 1 - (1 - t) ** 3;
      // Yakınlık çarpımsal, merkez doğrusal ilerler.
      const z = f.from.z * (f.to.z / f.from.z) ** e;
      const cx = (v: { x: number; z: number }): number => v.x + this.w / 2 / v.z, cy = (v: { y: number; z: number }): number => v.y + this.h / 2 / v.z;
      const k = f.from.z === f.to.z ? e : (1 / z - 1 / f.from.z) / (1 / f.to.z - 1 / f.from.z);
      this.view = { z, x: cx(f.from) + (cx(f.to) - cx(f.from)) * k - this.w / 2 / z, y: cy(f.from) + (cy(f.to) - cy(f.from)) * k - this.h / 2 / z };
      if (t >= 1) this.flight = null;
    }
    this.gl.draw(this.view, this.w, this.h, this.ratio, this.palette, (now - this.litAt) / 1000, this.motion);
    const c = this.ctx;
    c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    if (this.focus) this.drawVeil(this.focus);
    this.drawLinks(now);
    this.drawLabels();
    this.drawPins();
    this.drawGhost();
    this.onDrawn?.();
    if (this.flight || now < this.litUntil) this.redraw();
  }

  /** Kutunun o anki yakınlıkta görünen en yakın karşılığı. */
  private visible(b: Box): Box {
    let shown = b;
    for (let p = b.parent; p?.parent; p = p.parent) if (!open(p, this.view.z)) shown = p;
    return shown;
  }
  private merge(edges: Iterable<Edge>): Link[] {
    const out = new Map<string, Link>();
    for (const e of edges) {
      if (this.certainOnly && !e.certain) continue;
      const x = this.boxOf(e.from), y = this.boxOf(e.to);
      if (!x || !y) continue;
      const a = this.visible(x), b = this.visible(y);
      if (a === b || inside(a, b) || inside(b, a)) continue;
      const key = a.index + ':' + b.index, l = out.get(key);
      if (l) (l.count += e.count), (l.certain ||= e.certain);
      else out.set(key, { a, b, count: e.count, certain: e.certain });
    }
    return [...out.values()];
  }
  /** Odak dışındaki kutuları zemine yaklaştırır. */
  private drawVeil({ near, around }: { near: Set<Box>; around: Set<Box> }): void {
    const { x, y, z } = this.view, c = this.ctx;
    c.fillStyle = this.css['map-bg']!;
    c.globalAlpha = 0.74;
    const visit = (b: Box): void => {
      if (near.has(b)) return;
      const px = (b.x - x) * z, py = (b.y - y) * z, pw = b.w * z, ph = b.h * z;
      if (px > this.w || py > this.h || px + pw < 0 || py + ph < 0) return;
      if (!around.has(b)) c.fillRect(px - 1, py - 1, pw + 2, ph + 2);
      else if (open(b, z)) for (const k of b.children) visit(k);
    };
    for (const b of this.layout.root.children) visit(b);
    c.globalAlpha = 1;
  }
  private drawLinks(now: number): void {
    const c = this.ctx;
    if (this.mode.type === 'none') {
      if (this.items.length) return; // yanarken yalnızca etki görünsün
      // Uzaktan yalnızca birleşik ve en kalın bağlantılar.
      const key = this.view.z.toFixed(4);
      if (this.overview.key !== key && (now - this.overviewAt > 140 || !this.flight)) {
        this.overviewAt = now;
        const all = this.merge(this.graph().allEdges()).sort((a, b) => b.count - a.count);
        this.overview = { key, links: all.slice(0, 90) };
      }
      const max = this.overview.links[0]?.count ?? 1;
      for (const l of this.overview.links) this.curve(l, this.css.link!, 0.1 + 0.4 * Math.sqrt(l.count / max), 0.8 + 3 * Math.sqrt(l.count / max), false);
      return;
    }
    const sel = this.selected ? this.boxOf(this.selected) : null;
    for (const l of this.merge(this.mode.edges).slice(0, 600)) {
      const out = this.mode.type === 'path' || (sel !== null && (l.a === sel || inside(sel, l.a) || inside(l.a, sel)));
      // Odakta, seçilene değmeyen komşu bağlantılar da görünür.
      const into = sel !== null && (l.b === sel || inside(sel, l.b) || inside(l.b, sel));
      this.curve(l, this.css[this.mode.type === 'path' ? 'select' : out ? 'uses' : into ? 'used-by' : 'link']!, out || into ? 0.85 : 0.5, Math.min(4, 1.3 + Math.log2(l.count) * 0.5), true);
    }
    c.globalAlpha = 1;
  }
  /** Notlu kutuların sağ üstünde etiketi ya da küçük bir işaret. */
  private drawPins(): void {
    if (!this.pins.size) return;
    const c = this.ctx, { x, y, z } = this.view, by = new Map<Box, Set<string>>();
    for (const [id, tags] of this.pins) {
      const b = this.layout.byId.get(id);
      if (!b) continue;
      const v = this.visible(b), set = by.get(v) ?? new Set<string>();
      for (const s of tags) set.add(s);
      by.set(v, set);
    }
    for (const [b, tags] of by) {
      const px = (b.x - x) * z, py = (b.y - y) * z, pw = b.w * z, ph = b.h * z;
      if (px > this.w || py > this.h || px + pw < 0 || py + ph < 0 || pw < 8 || ph < 6) continue;
      const first = [...tags][0], font = '600 10.5px "Segoe UI Variable Text","Segoe UI",sans-serif';
      const s = first && pw > 76 && ph > 22 ? this.text(first + (tags.size > 1 ? ` +${tags.size - 1}` : ''), font, pw * 0.55) : '';
      c.fillStyle = this.css.select!;
      c.beginPath();
      if (!s) {
        c.arc(px + pw - 4, py + 4, Math.min(5, ph * 0.3), 0, Math.PI * 2);
        c.fill();
        continue;
      }
      const w = this.widths.get(font + s) ?? c.measureText(s).width;
      c.roundRect(px + pw - w - 12, py - 5, w + 12, 16, 4);
      c.fill();
      c.font = font;
      c.textAlign = 'left';
      c.fillStyle = this.css['map-bg']!;
      c.fillText(s, px + pw - w - 6, py + 3.5);
    }
  }
  private drawGhost(): void {
    if (!this.ghost) return;
    const { box: b, dx, dy } = this.ghost, { x, y, z } = this.view, c = this.ctx;
    c.beginPath();
    c.roundRect((b.x + dx - x) * z, (b.y + dy - y) * z, b.w * z, b.h * z, 6);
    c.fillStyle = c.strokeStyle = this.css.select!;
    c.globalAlpha = 0.18;
    c.fill();
    c.globalAlpha = 1;
    c.lineWidth = 2;
    c.stroke();
  }
  private curve(l: Link, color: string, alpha: number, width: number, arrow: boolean): void {
    const { x, y, z } = this.view, c = this.ctx;
    const mid = (b: Box): [number, number] => [(b.x + b.w / 2 - x) * z, (b.y + b.h / 2 - y) * z];
    const [ax, ay] = mid(l.a), [bx, by] = mid(l.b);
    if (Math.max(ax, bx) < -200 || Math.min(ax, bx) > this.w + 200 || Math.max(ay, by) < -200 || Math.min(ay, by) > this.h + 200) return;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1, bend = Math.min(70, len * 0.16);
    const mx = (ax + bx) / 2 - (dy / len) * bend, my = (ay + by) / 2 + (dx / len) * bend;
    const [sx, sy] = clip(l.a, ax, ay, mx, my, z), [ex, ey] = clip(l.b, bx, by, mx, my, z);
    c.globalAlpha = alpha;
    c.strokeStyle = c.fillStyle = color;
    c.lineWidth = width;
    c.setLineDash(l.certain ? [] : [5, 5]);
    c.beginPath();
    c.moveTo(sx, sy);
    c.quadraticCurveTo(mx, my, ex, ey);
    c.stroke();
    if (arrow) {
      const a = Math.atan2(ey - my, ex - mx), s = 6 + width;
      c.setLineDash([]);
      c.beginPath();
      c.moveTo(ex, ey);
      c.lineTo(ex - Math.cos(a - 0.45) * s, ey - Math.sin(a - 0.45) * s);
      c.lineTo(ex - Math.cos(a + 0.45) * s, ey - Math.sin(a + 0.45) * s);
      c.fill();
    }
    c.setLineDash([]);
    c.globalAlpha = 1;
  }

  private text(s: string, font: string, max: number): string {
    const c = this.ctx;
    c.font = font;
    const key = font + s;
    let w = this.widths.get(key);
    if (w === undefined) {
      if (this.widths.size > 20000) this.widths.clear();
      this.widths.set(key, (w = c.measureText(s).width));
    }
    if (w <= max) return s;
    const keep = Math.floor((s.length * max) / w) - 1;
    return keep < 2 ? '' : s.slice(0, keep) + '…';
  }
  private drawLabels(): void {
    const { x, y, z } = this.view, c = this.ctx;
    c.textBaseline = 'middle';
    const ui = '"Segoe UI Variable Text","Segoe UI",sans-serif', mono = '"Cascadia Mono",Consolas,monospace';
    const { focus } = this;
    const visit = (b: Box, near = !focus): void => {
      const px = (b.x - x) * z, py = (b.y - y) * z, pw = b.w * z, ph = b.h * z;
      if (px > this.w || py > this.h || px + pw < 0 || py + ph < 0) return;
      near ||= focus!.near.has(b);
      if (!near && !focus!.around.has(b)) return; // silik kutunun adı üstüne gelince okunur
      const isOpen = open(b, z), m = this.marks.get(b.index), own = !!m;
      const hot = own && m.heat === 1 ? this.css['lit-ink']! : null;
      const file = b.kind === 'file', folder = b.kind === 'folder';
      const strong = folder || file;
      c.fillStyle = hot ?? (strong ? this.css.ink! : this.css.ink!);
      const family = strong ? ui : mono;
      if (isOpen) {
        const size = folder ? Math.max(11, Math.min(26, b.head * z * 0.56)) : Math.max(10, Math.min(15, b.head * z * 0.52));
        if (b.head * z > size * 0.95) {
          // Başlık, kutu ekrandan taşsa da görünür kalır.
          const left = Math.max(px, 0) + Math.min(14, 9 * Math.max(z, 0.6)), room = Math.min(px + pw, this.w) - left - 8;
          const s = this.text(b.label, `${strong ? 600 : 500} ${size}px ${family}`, room);
          c.globalAlpha = folder ? 0.78 : 1;
          if (s) c.fillText(s, left, py + (b.head * z) / 2 + 1);
          c.globalAlpha = 1;
        }
        for (const k of b.children) visit(k, near);
        return;
      }
      const size = strong ? Math.max(10, Math.min(15, ph * 0.3, 7 + z * 9)) : Math.min(13.5, Math.max(9.5, 12 * z));
      if (pw < 30 || ph < size + 1) return;
      const glyph = !strong && pw > 60 ? GLYPH[b.kind] : undefined, pad = strong ? 7 : 6;
      let left = px + pad;
      if (glyph) {
        c.font = `500 ${size - 1}px ${mono}`;
        c.globalAlpha = 0.5;
        c.fillText(glyph, left, py + Math.min(ph / 2, size * 0.95 + 1));
        c.globalAlpha = 1;
        left += size * 0.95;
      }
      const room = px + pw - left - pad + 2;
      let fits = size;
      let s = this.text(b.label, `${strong ? 600 : 400} ${size}px ${family}`, room);
      if (strong && s !== b.label) {
        // Kesmeden önce biraz küçült, sonra uzantıyı bırak.
        fits = 9;
        s = this.text(b.label, `600 ${fits}px ${family}`, room);
        if (s !== b.label && file) s = this.text(b.label.replace(/\.\w+$/, ''), `600 ${fits}px ${family}`, room);
      }
      if (!s || ph < fits + 1) return;
      if (file && !b.analyzed) c.fillStyle = this.css.muted!;
      if (strong) {
        c.textAlign = 'center';
        c.fillText(s, px + pw / 2, py + ph / 2);
        c.textAlign = 'left';
      } else c.fillText(s, left, py + Math.min(ph / 2, size * 0.95 + 1));
    };
    for (const b of this.layout.root.children) visit(b, !focus);
    const hv = this.hover;
    if (hv) {
      // Sığmayan adın tamamı, imlecin üstündeki kutunun yanında.
      const px = (hv.x - x) * z, py = (hv.y - y) * z, pw = hv.w * z, ph = hv.h * z;
      c.strokeStyle = this.css.select!;
      c.lineWidth = 1.5;
      c.globalAlpha = 0.75;
      c.beginPath();
      c.roundRect(px + 0.5, py + 0.5, pw - 1, ph - 1, Math.min(6, ph * 0.2));
      c.stroke();
      c.globalAlpha = 1;
      if (!open(hv, z)) {
        const label = hv.kind === 'folder' ? hv.id : hv.kind === 'file' ? hv.label : hv.id.split('#')[1]!;
        c.font = `500 12px ${ui}`;
        const tw = c.measureText(label).width + 16, tx = Math.max(4, Math.min(this.w - tw - 4, px + pw / 2 - tw / 2)), ty = py > 30 ? py - 27 : py + ph + 5;
        c.fillStyle = this.css.ink!;
        c.beginPath();
        c.roundRect(tx, ty, tw, 22, 5);
        c.fill();
        c.fillStyle = this.css['map-bg']!;
        c.fillText(label, tx + 8, ty + 11.5);
      }
    }
  }
}

const inside = (outer: Box, b: Box): boolean => {
  for (let p = b.parent; p; p = p.parent) if (p === outer) return true;
  return false;
};
/** Eğrinin kutu kenarına değdiği nokta. */
function clip(b: Box, cx: number, cy: number, tx: number, ty: number, z: number): [number, number] {
  const dx = tx - cx, dy = ty - cy, hw = (b.w * z) / 2 + 2, hh = (b.h * z) / 2 + 2;
  const k = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity, 1);
  return [cx + dx * k, cy + dy * k];
}
