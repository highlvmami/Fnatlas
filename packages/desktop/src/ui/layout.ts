import type { FileResult, SymbolKind, SymbolNode } from '@fnatlas/core/model';

export interface Box {
  id: string;
  kind: 'folder' | 'file' | SymbolKind;
  label: string;
  parent: Box | null;
  children: Box[];
  /** Harita koordinatları (mutlak). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Başlık şeridinin yüksekliği. */
  head: number;
  /** Çizim listesindeki sırası. */
  index: number;
  analyzed: boolean;
}
export interface Layout {
  root: Box;
  boxes: Box[];
  byId: Map<string, Box>;
}

const GRID = 4;
const snap = (v: number): number => Math.ceil(v / GRID) * GRID;

export type Moves = Readonly<Record<string, readonly [x: number, y: number]>>;
/** Elle yerleştirilen kutular. Yalnızca en son ölçüde uygulanır; otomatik yerleşimin seçimini değiştirmez. */
let moved: Moves = {};
/** Kutunun üst kutu içindeki yeri; moves bu değerlerle tutulur. */
export const spotOf = (b: Box): [number, number] => (b.parent ? [b.x - b.parent.x - PAD, b.y - b.parent.y - b.parent.head - PAD / 2] : [0, 0]);
const PAD = 18;

/** Klasör → dosya → sembol kutuları. Aynı girdi her zaman aynı haritayı verir. */
export function buildLayout(files: Iterable<FileResult>, moves: Moves = {}): Layout {
  moved = {};
  const root = make('', 'folder', '', null);
  const folders = new Map<string, Box>([['', root]]);
  const folder = (dir: string): Box => {
    const have = folders.get(dir);
    if (have) return have;
    const i = dir.lastIndexOf('/');
    const up = folder(i < 0 ? '' : dir.slice(0, i));
    const b = make(dir + '/', 'folder', dir.slice(i + 1), up);
    folders.set(dir, b);
    return b;
  };
  for (const r of [...files].sort((a, b) => (a.file.path < b.file.path ? -1 : 1))) {
    const p = r.file.path, i = p.lastIndexOf('/');
    const f = make(p, 'file', p.slice(i + 1), folder(i < 0 ? '' : p.slice(0, i)));
    f.analyzed = r.file.analyzed;
    fillFile(f, r);
  }
  collapse(root);
  // Klasörlerin iç oranı bütün haritanın oranını belirler; ekrana en iyi oturan seçilir.
  const leaves = filesIn(root);
  leaves.forEach((f) => measure(f, 1.3));
  const fit = (ideal: number): number => {
    measureFolders(root, ideal);
    return Math.max(root.w / 1.45, root.h);
  };
  const ideals = [0.7, 0.9, 1.15, 1.45, 1.9];
  const costs = ideals.map(fit);
  moved = moves;
  fit(ideals[costs.indexOf(Math.min(...costs))]!);
  const boxes: Box[] = [], byId = new Map<string, Box>();
  const place = (b: Box, x: number, y: number): void => {
    b.x += x;
    b.y += y;
    b.index = boxes.length;
    boxes.push(b);
    byId.set(b.id, b);
    for (const c of b.children) place(c, b.x, b.y);
  };
  place(root, 0, 0);
  return { root, boxes, byId };
}

function make(id: string, kind: Box['kind'], label: string, parent: Box | null): Box {
  const b: Box = { id, kind, label, parent, children: [], x: 0, y: 0, w: 0, h: 0, head: 0, index: 0, analyzed: true };
  parent?.children.push(b);
  return b;
}

/** router.get('/logs') kutuda "get /logs" diye durur; tam adı panelde yazar. */
const short = (name: string): string => name.replace(/^[^('"]*\.(?=[\w$]+\()/, '').replace(/\('(.*)'\)$/, ' $1');

function fillFile(f: Box, r: FileResult): void {
  const byId = new Map<string, Box>();
  const add = (s: SymbolNode): void => {
    const parent = (s.parent && byId.get(s.parent)) || f;
    // Üst sembolün adı zaten kutusunda yazıyor.
    const up = parent === f ? '' : r.symbols.find((x) => x.id === s.parent)!.name + '.';
    const b = make(s.id, s.kind, up && s.name.startsWith(up) ? s.name.slice(up.length) : s.kind === 'callback' ? short(s.name) : s.name, parent);
    b.w = snap(Math.min(230, Math.max(64, b.label.length * 6.6 + 26)));
    b.h = snap(20 + Math.sqrt(Math.min(s.endLine - s.line, 400)) * 3.2);
    byId.set(s.id, b);
  };
  r.symbols.forEach(add);
  if (!f.children.length) {
    f.w = snap(Math.min(240, Math.max(96, f.label.length * 7.2 + 24)));
    f.h = snap(34 + Math.sqrt(Math.min(r.file.lines, 4000)) * 1.6);
  }
}

/** İçinde tek klasör olan klasörler tek kutuda birleşir: src/main */
function collapse(b: Box): void {
  b.children.forEach(collapse);
  if (b.kind !== 'folder' || !b.parent) return;
  const only = b.children.length === 1 && b.children[0]!.kind === 'folder' ? b.children[0]! : null;
  if (!only) return;
  b.label = `${b.label}/${only.label}`;
  b.id = only.id;
  b.children = only.children;
  for (const c of b.children) c.parent = b;
}

const filesIn = (b: Box): Box[] => (b.kind === 'folder' ? b.children.flatMap(filesIn) : [b]);
function measureFolders(b: Box, ideal: number): void {
  if (b.kind !== 'folder') return;
  for (const c of b.children) measureFolders(c, ideal);
  pack(b, b.parent ? ideal : 1.45);
}
function measure(b: Box, ideal: number): void {
  b.children.forEach((c) => measure(c, ideal));
  pack(b, ideal);
}
function pack(b: Box, ideal: number): void {
  if (!b.children.length) return;
  const [gap, pad] = b.kind === 'folder' ? [18, PAD] : b.kind === 'file' ? [6, 10] : [5, 7];
  const area = b.children.reduce((n, c) => n + (c.w + gap) * (c.h + gap), 0);
  const label = b.kind === 'folder' ? 0 : b.label.length * (b.kind === 'file' ? 8 : 6.6) + 30;
  const widest = Math.max(...b.children.map((c) => c.w));
  // Sembollerin sırası dosyadaki sıradır; dosya ve klasörler sıkışık dursun diye boya göre dizilir.
  if (b.kind === 'folder') b.children.sort((x, y) => Math.ceil(y.h / 48) - Math.ceil(x.h / 48) || (x.id < y.id ? -1 : 1));
  // Birkaç genişlik denenir; boşluğu az ve ekrana yakın oranda olan kalır.
  let best = Infinity, chosen = 0;
  for (const k of b.kind === 'folder' ? [0.8, 0.95, 1.1, 1.25, 1.4, 1.6, 1.8, 2.05] : [1, 1.15, 1.35]) {
    const width = Math.max(widest, Math.min(label, 420), Math.sqrt(area) * k);
    const s = skyline(b.children, width, gap);
    const shape = Math.max(s.w / s.h / ideal, ideal / (s.w / s.h));
    const cost = s.w * s.h * shape ** 0.9;
    if (cost < best - 0.5) (best = cost), (chosen = width);
  }
  const auto = skyline(b.children, chosen, gap), size = b.kind === 'folder' && b.children.some((c) => moved[c.id]) ? settle(b.children, gap) : auto;
  // Büyük klasörün başlığı uzaktan da okunsun diye onunla birlikte büyür.
  b.head = b.kind === 'folder' ? Math.min(220, Math.max(26, Math.sqrt(size.w * size.h) * 0.06)) : b.kind === 'file' ? 26 : 21;
  if (!b.parent) b.head = 0;
  for (const c of b.children) {
    c.x += pad; // skyline x ve y'yi her seferinde baştan yazar
    c.y += b.head + (b.kind === 'folder' ? pad / 2 : 0);
  }
  const roomy = b.kind === 'file' ? 24 : GRID; // küçük eklemeler komşuları oynatmasın
  b.w = Math.ceil((size.w + pad * 2) / roomy) * roomy;
  b.h = Math.ceil((size.h + b.head + pad * (b.kind === 'folder' ? 1.5 : 1)) / roomy) * roomy;
}

/** Elle yerleştirilenler yerinde durur; üstüne denk gelen öbür kutular aşağı kayar. */
function settle(items: Box[], gap: number): { w: number; h: number } {
  for (const b of items) if (moved[b.id]) [b.x, b.y] = moved[b.id]!;
  const order = [...items].sort((a, b) => Number(!!moved[b.id]) - Number(!!moved[a.id]) || a.y - b.y || a.x - b.x), done: Box[] = [];
  for (const b of order) {
    for (let hit: Box | undefined; (hit = done.find((o) => b.x < o.x + o.w + gap && o.x < b.x + b.w + gap && b.y < o.y + o.h + gap && o.y < b.y + b.h + gap)); ) b.y = hit.y + hit.h + gap;
    done.push(b);
  }
  return { w: Math.max(...items.map((b) => b.x + b.w)), h: Math.max(...items.map((b) => b.y + b.h)) };
}

/** Kutuları sırasıyla, en alçak boşluğa yerleştirir. */
function skyline(items: Box[], width: number, gap: number): { w: number; h: number } {
  let line: { x: number; y: number; w: number }[] = [{ x: 0, y: 0, w: width + gap }];
  let maxW = 0, maxH = 0;
  for (const it of items) {
    const w = it.w + gap, h = it.h + gap;
    let best: { x: number; y: number } | null = null;
    for (let i = 0; i < line.length; i++) {
      const x = line[i]!.x;
      if (x + w > width + gap + 0.01) break;
      let y = 0;
      for (let j = i, left = w; j < line.length && left > 0.01; left -= line[j]!.w, j++) y = Math.max(y, line[j]!.y);
      if (!best || y < best.y - 0.01) best = { x, y };
    }
    const at = best ?? { x: 0, y: Math.max(...line.map((s) => s.y)) };
    it.x = at.x;
    it.y = at.y;
    const next: typeof line = [];
    let placed = false;
    for (const s of line) {
      const end = s.x + s.w;
      if (end <= at.x || s.x >= at.x + w) {
        if (s.x >= at.x + w && !placed) (next.push({ x: at.x, y: at.y + h, w }), (placed = true));
        next.push(s);
        continue;
      }
      if (s.x < at.x) next.push({ x: s.x, y: s.y, w: at.x - s.x });
      if (!placed) (next.push({ x: at.x, y: at.y + h, w }), (placed = true));
      if (end > at.x + w) next.push({ x: at.x + w, y: s.y, w: end - at.x - w });
    }
    if (!placed) next.push({ x: at.x, y: at.y + h, w });
    line = next;
    maxW = Math.max(maxW, at.x + it.w);
    maxH = Math.max(maxH, at.y + it.h);
  }
  return { w: maxW, h: maxH };
}
