import { Flow } from './flow.ts';
import { shortName } from './names.ts';
import { fileOf, type Edge, type FileNode, type Fix, type FileResult, type ImpactItem, type PathStep, type SymbolNode } from './model.ts';

/** Bellekteki bağlantı grafiği ve üzerindeki sorgular. */
export class Graph {
  readonly results = new Map<string, FileResult>();
  readonly symbols = new Map<string, SymbolNode>();
  private readonly byShort = new Map<string, string[]>();
  private readonly byProp = new Map<string, string[]>();
  private readonly kids = new Map<string, string[]>();
  private out = new Map<string, Edge[]>();
  private in = new Map<string, Edge[]>();
  private dirty = true;
  private fixes: readonly Fix[] = [];
  private joined: Flow | null = null;

  set(r: FileResult): void {
    this.declare(r.file, r.symbols, r.props);
    this.results.set(r.file.path, r);
    this.dirty = true;
  }
  /** Bağlantılar çözülmeden önce yalnızca sembolleri tanıtır. */
  declare(file: FileNode, symbols: SymbolNode[], props: [string, string][]): void {
    this.forget(file.path);
    for (const s of symbols) {
      this.symbols.set(s.id, s);
      const n = shortName(s.name);
      this.byShort.set(n, [...(this.byShort.get(n) ?? []), s.id]);
      if (s.parent) this.kids.set(s.parent, [...(this.kids.get(s.parent) ?? []), s.id]);
    }
    for (const [name, id] of props) push(this.byProp, name, id);
    this.results.set(file.path, { file, symbols, edges: [], bodyHash: '', props });
    this.dirty = true;
  }
  delete(file: string): void {
    this.forget(file);
    this.results.delete(file);
    this.dirty = true;
  }
  private forget(file: string): void {
    for (const [name] of this.results.get(file)?.props ?? []) {
      const left = this.byProp.get(name)?.filter((x) => fileOf(x) !== file) ?? [];
      if (left.length) this.byProp.set(name, left);
      else this.byProp.delete(name);
    }
    for (const s of this.results.get(file)?.symbols ?? []) {
      this.symbols.delete(s.id);
      const n = shortName(s.name);
      const left = this.byShort.get(n)?.filter((x) => x !== s.id) ?? [];
      if (left.length) this.byShort.set(n, left);
      else this.byShort.delete(n);
      if (s.parent) this.kids.delete(s.parent);
    }
  }
  has = (id: string): boolean => this.symbols.has(id) || this.results.has(id);
  named = (n: string): readonly string[] => this.byShort.get(n) ?? [];
  reachable = (prop: string): readonly string[] => this.byProp.get(prop) ?? [];
  childrenOf = (id: string): readonly string[] => this.kids.get(id) ?? [];

  /** Elle yapılan düzeltmeler. Yeri artık bulunmayanlar beklemede kalır, geri gelirse yeniden uygulanır. */
  fix(list: readonly Fix[]): void {
    this.fixes = list;
    this.dirty = true;
  }
  /** Satırı içeren en dar tanım; yoksa dosya. */
  at(file: string, line: number): string | null {
    const r = this.results.get(file);
    if (!r) return null;
    return r.symbols.filter((s) => s.line <= line && s.endLine >= line).sort((a, b) => a.endLine - a.line - (b.endLine - b.line))[0]?.id ?? file;
  }

  private build(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.out = new Map();
    this.in = new Map();
    const hidden = new Set(this.fixes.filter((f) => f.do === 'hide').map((f) => `${f.from}\n${f.to}`));
    const add = (e: Edge): void => {
      if (!this.has(e.to) || !this.has(e.from) || (hidden.size && hidden.has(`${e.from}\n${e.to}`))) return;
      push(this.out, e.from, e);
      push(this.in, e.to, e);
    };
    for (const r of this.results.values()) for (const e of r.edges) add(e);
    for (const e of this.dispatch()) add(e);
    this.joined = new Flow(this);
    for (const e of this.joined.edges()) add(e);
    for (const f of this.fixes)
      if (f.do === 'add' && !this.out.get(f.from)?.some((e) => e.to === f.to)) add({ from: f.from, to: f.to, kind: 'ref', certain: true, reason: 'manual', line: this.symbols.get(f.from)?.line ?? 1, count: 1 });
  }

  /** Arayüz ya da üst sınıf yöntemi → onu uygulayan alt sınıf yöntemi. Hangisinin çalışacağı baştan bilinemez. */
  private dispatch(): Edge[] {
    const bases = new Map<string, Edge[]>();
    for (const r of this.results.values()) for (const e of r.edges) if (e.kind === 'extends') push(bases, e.from, e);
    const edges: Edge[] = [];
    for (const [cls] of bases) {
      if (this.symbols.get(cls)?.kind !== 'class') continue;
      for (const m of this.childrenOf(cls)) {
        const s = this.symbols.get(m)!;
        if (s.kind !== 'method') continue;
        const seen = new Set<string>([cls]);
        const climb = (c: string): void => {
          for (const e of bases.get(c) ?? []) {
            if (seen.has(e.to)) continue;
            seen.add(e.to);
            const base = this.childrenOf(e.to).find((x) => shortName(this.symbols.get(x)!.name) === shortName(s.name));
            if (base) edges.push({ from: base, to: m, kind: 'dispatch', certain: false, reason: 'dispatch', line: s.line, at: s.file, count: 1 });
            else climb(e.to);
          }
        };
        climb(cls);
      }
    }
    return edges;
  }

  /** Düğme, istek, rota ve tablo yolları. */
  flow(): Flow {
    this.build();
    return this.joined!;
  }

  uses(id: string): readonly Edge[] {
    this.build();
    return this.out.get(id) ?? [];
  }
  usedBy(id: string): readonly Edge[] {
    this.build();
    return this.in.get(id) ?? [];
  }
  allEdges(): Edge[] {
    this.build();
    return [...this.out.values()].flat();
  }

  /**
   * Değişen yerlerden geriye doğru, onları kullananları bulur.
   * Yalnızca kesin bağlantılarla ulaşılan yer kesindir; yolda tek bir olası bağlantı varsa sonuç olasıdır.
   */
  impact(seeds: string[]): ImpactItem[] {
    this.build();
    const items = new Map<string, ImpactItem>();
    for (const id of seeds) items.set(id, { id, depth: 0, certain: true, via: null });
    const walk = (certainOnly: boolean): void => {
      let level = [...items.values()];
      level.sort((a, b) => a.depth - b.depth);
      const queue = level;
      for (let i = 0; i < queue.length; i++) {
        const cur = queue[i]!;
        const kind = this.symbols.get(cur.id)?.kind;
        // Bir dosyanın üst düzey kodu etkilendiyse orada durulur; yalnızca doğrudan değişen dosya onu içe aktaranlara ulaşır.
        const isFile = !cur.id.includes('#');
        if (isFile && cur.depth > 0) continue;
        for (const e of this.in.get(cur.id) ?? []) {
          if (e.kind === 'import' && !isFile) continue;
          if (e.kind === 'type' && cur.depth > 0 && kind !== 'type' && kind !== 'member') continue;
          const certain = cur.certain && e.certain && e.kind !== 'import';
          if (certainOnly && !certain) continue;
          if (items.has(e.from)) continue;
          const item = { id: e.from, depth: cur.depth + 1, certain, via: cur.id };
          items.set(e.from, item);
          queue.push(item);
        }
      }
      level = [];
    };
    walk(true);
    walk(false);
    return [...items.values()].sort((a, b) => a.depth - b.depth || a.id.localeCompare(b.id));
  }

  /** İki yer arasındaki en kısa yol (from, to'yu kullanıyor). Önce yalnızca kesin bağlantılar denenir. */
  path(from: string, to: string): PathStep[] | null {
    this.build();
    // Dosya ya da sınıf seçildiyse içindekiler de sayılır.
    const members = (id: string): string[] => {
      if (!id.includes('#')) return [id, ...(this.results.get(id)?.symbols.map((s) => s.id) ?? [])];
      const all = [id];
      for (let i = 0; i < all.length; i++) all.push(...this.childrenOf(all[i]!));
      return all;
    };
    const starts = members(from), goals = new Set(members(to));
    for (const certainOnly of [true, false]) {
      const prev = new Map<string, Edge | null>(starts.map((s) => [s, null]));
      const queue = [...starts];
      for (let i = 0; i < queue.length; i++) {
        const cur = queue[i]!;
        if (goals.has(cur) && !(starts.includes(cur) && from !== to && !goals.has(from))) {
          const steps: PathStep[] = [];
          for (let id: string | null = cur; id; ) {
            const e: Edge | null = prev.get(id) ?? null;
            steps.unshift({ id, edge: e });
            id = e?.from ?? null;
          }
          return steps;
        }
        for (const e of this.out.get(cur) ?? []) {
          if ((certainOnly && !e.certain) || prev.has(e.to) || e.kind === 'import') continue;
          prev.set(e.to, e);
          queue.push(e.to);
        }
      }
    }
    return null;
  }

  /** Bu dosyaları doğrudan ya da dolaylı içe aktaran dosyalar. */
  importers(files: Iterable<string>, deep: boolean): Set<string> {
    this.build();
    const seen = new Set<string>();
    const queue = [...files];
    const start = new Set(queue);
    for (let i = 0; i < queue.length; i++) {
      for (const e of this.in.get(queue[i]!) ?? []) {
        const f = fileOf(e.from);
        if (e.kind !== 'import' || seen.has(f) || start.has(f)) continue;
        seen.add(f);
        if (deep) queue.push(f);
      }
    }
    return seen;
  }
}

const push = <T>(m: Map<string, T[]>, k: string, v: T): void => {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
};
