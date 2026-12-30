import type { Arg, Call, Facts, Link, Listener, Part, RouteFact, Step } from './facts.ts';
import type { Graph } from './graph.ts';
import { fileOf, type Edge } from './model.ts';
import type { ColumnUse, TableMode } from './sql.ts';

/** Haritadaki bir yer ve satırı. */
export interface Place { id: string; line: number; certain: boolean }
export interface Guard { text: string; id: string | null; /** İsteği geri çevirebiliyor (401/403 ya da adı öyle söylüyor) */ blocks: boolean }
export interface TableUse extends Place { name: string; mode: TableMode }
export interface Route {
  /** `GET /api/posts/:id` */
  key: string;
  method: string;
  path: string;
  /** Adres bütünüyle okunabildi ve sunucuya bağlandığı yer bulundu. */
  certain: boolean;
  file: string;
  line: number;
  handler: Place | null;
  guards: Guard[];
  tables: TableUse[];
  /** İstek gönderen yerler */
  callers: Place[];
  buttons: number[];
}
export interface Request extends Place {
  method: string | null;
  /** Bilinmeyen bölümler `…` ile; bütünüyle bilinmiyorsa null */
  url: string | null;
  external: boolean;
  routes: { key: string; certain: boolean }[];
  buttons: number[];
}
export interface Button extends Place {
  event: string;
  label: string;
  /** Requests içindeki sıraları */
  requests: number[];
}
export interface TableInfo {
  name: string;
  columns: string[];
  uses: TableUse[];
}
export interface Warning extends Place {
  kind: 'unguarded' | 'loop' | 'missing' | 'uncalled';
  /** Adres, tablo ya da istek */
  what: string;
}
export interface FlowReport {
  routes: Route[];
  requests: Request[];
  buttons: Button[];
  tables: TableInfo[];
  env: { name: string; uses: Place[] }[];
  warnings: Warning[];
}
export interface FlowStep {
  kind: 'button' | 'code' | 'request' | 'route' | 'guard' | 'table';
  text: string;
  id: string | null;
  line: number;
  certain: boolean;
}

interface Site { file: string; from: string; line: number; in: number; url: Part[]; method: Part }
interface Start { ids: Link[]; block: [file: string, index: number] | null; param?: number }
interface Hit { prev: string | null; certain: boolean; line: number }

/** Adına göre giriş ya da yetki kontrolü. Oturumu yalnızca okuyan ve hız sınırlayan ara katmanlar kontrol sayılmaz. */
const GUARD = /auth|login|jwt|role|admin|staff|permission|guard|protect|acl\b|require[A-Z]|ensure/i;
const NOT_GUARD = /limit|rate|throttle|session\(|cookie|csrf|cors|helmet/i;
const LIMIT = 4000;

/** İki desen: rota (`/a/:id`) ile istek (`/a/…`). 2 kesin, 1 olası, 0 uymuyor. */
export function matchPath(route: string, url: string): 0 | 1 | 2 {
  const a = route.split('/').filter(Boolean), b = url.split('/').filter(Boolean);
  let sure = true;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const r = a[i], u = b[i];
    if (r === '*' || r === '(.*)' || r?.startsWith('*')) return sure ? 2 : 1;
    if (r === undefined || u === undefined) return r?.endsWith('?') && i === a.length - 1 && u === undefined && sure ? 2 : 0;
    if (r.startsWith(':')) { if (/[(+*]/.test(r) || !/^:\w+\??$/.test(r)) sure = false; continue; }
    if (!u.includes('…')) { if (r.toLowerCase() !== u.toLowerCase()) return 0; continue; }
    // Değişken bölüm, sabit bir bölüme de denk gelebilir.
    const rx = new RegExp('^' + u.split('…').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
    if (!rx.test(r)) return 0;
    sure = false;
  }
  return sure ? 2 : 1;
}

const clean = (p: string): string => '/' + p.split('/').filter(Boolean).join('/');

export class Flow {
  private readonly g: Graph;
  private readonly facts = new Map<string, Facts>();
  /** Fonksiyon → içindeki istek kalıpları (parametreleri henüz dolmamış) */
  private sites: Site[] = [];
  private readonly rawRoutes: (Omit<Route, 'tables' | 'callers' | 'buttons'> & { start: Start })[] = [];
  private readonly matched: { site: Site; url: string | null; external: boolean; routes: { i: number; certain: boolean }[] }[] = [];
  /** Tarayıcı olayıyla çalışan bloklar: saran fonksiyon çağrılınca çalışmaz. */
  private readonly deferred = new Set<string>();
  /** Bir fonksiyonun olaya bağladığı parametreler: "fonksiyon\nsıra" */
  private readonly wired = new Set<string>();
  private readonly skip = new Set<string>();
  private readonly starts: { file: string; l: Pick<Listener, 'from' | 'line' | 'event' | 'label'>; start: Start }[];
  private readonly blocksOf = new Map<string, [string, number][]>();
  private cache: FlowReport | null = null;
  private hits: { buttons: Map<string, Hit>[]; routes: Map<string, Hit>[] } = { buttons: [], routes: [] };

  constructor(graph: Graph) {
    this.g = graph;
    for (const [f, r] of graph.results) if (r.facts) {
      this.facts.set(f, r.facts);
      r.facts.blocks.forEach((b, i) => { const l = this.blocksOf.get(b.from) ?? []; l.push([f, i]); this.blocksOf.set(b.from, l); });
    }
    this.starts = this.buttons();
    // Yalnızca olaya bağlansın diye verilen fonksiyon, veren kod çalışınca çalışmaz.
    const called = new Set<string>();
    for (const f of this.facts.values()) {
      const handed = new Set(f.handed.map((h) => h.edge));
      for (const h of f.handed) if (!this.wired.has(`${h.to}\n${h.arg}`)) called.add(h.edge);
      for (const k of f.inner) if (!handed.has(k) || !called.has(k)) this.skip.add(k);
    }
    this.join();
    this.collectSites();
    this.match();
  }

  /** İstek → rota bağlantıları; haritaya eklenir, böylece sunucudaki değişikliğin arayüzdeki etkisi de görünür. */
  edges(): Edge[] {
    const out = new Map<string, Edge>();
    for (const m of this.matched) for (const r of m.routes) {
      const to = this.rawRoutes[r.i]!.handler?.id;
      if (!to || to === m.site.from || !this.g.has(to) || !this.g.has(m.site.from)) continue;
      const k = `${m.site.from}\n${to}`, old = out.get(k), certain = r.certain && this.rawRoutes[r.i]!.certain;
      if (old) (old.count++, certain && !old.certain && ((old.certain = true), (old.line = m.site.line)));
      else out.set(k, { from: m.site.from, to, kind: 'http', certain, reason: 'route', line: m.site.line, count: 1 });
    }
    // onclick="kaydet()"
    for (const [file, f] of this.facts) for (const l of f.listeners) for (const [to, certain] of (l.h.names ?? []).flatMap((n) => this.global(file, n)))
      if (!out.has(`${file}\n${to}`)) out.set(`${file}\n${to}`, { from: file, to, kind: 'call', certain, reason: certain ? 'resolved' : 'name', line: l.line, count: 1 });
    return [...out.values()];
  }

  private denies(id: string, status: 401 | 403): boolean { return this.facts.get(fileOf(id))?.denies.some((d) => d[0] === id && d[1] === status) ?? false; }

  // ---- Rotalar ----
  private join(): void {
    const items = new Map<string, (RouteFact & { file: string })[]>();
    const apps = new Set<string>(), known = new Set<string>(), inFile = new Map<string, string[]>(), inFn = new Map<string, string>();
    for (const [file, f] of this.facts) {
      for (const r of f.routers) {
        known.add(r.id);
        if (r.app) apps.add(r.id);
        inFile.set(file, [...(inFile.get(file) ?? []), r.id]);
        if (r.id.includes('::')) inFn.set(r.id.slice(0, r.id.lastIndexOf('::')), r.id);
      }
      for (const r of f.routes) items.set(r.router, [...(items.get(r.router) ?? []), { ...r, file }]);
    }
    const routerOf = (s: Step): string | null => {
      for (const [id] of s.to ?? []) { if (items.has(id) || known.has(id)) return id; const made = inFn.get(id); if (made) return made; }
      const list = s.file ? (inFile.get(s.file) ?? []) : [];
      return list.length === 1 ? list[0]! : (list.find((id) => this.g.symbols.get(id)?.exported) ?? null);
    };
    const mounted = new Set<string>();
    for (const l of items.values()) for (const r of l) if (r.method === 'use') for (const s of r.steps) { const id = routerOf(s); if (id && id !== r.router) mounted.add(id); }

    const guard = (s: Step, file: string): Guard => {
      const to = s.to?.[0]?.[0] ?? null;
      const denies = !!to && [...this.reach({ ids: s.to!, block: null }).keys()].some((x) => this.denies(x, 401));
      return { text: s.text || (to ? to.slice(to.indexOf('#') + 1) : `${file.split('/').pop()}`), id: to, blocks: denies || (GUARD.test(s.text) && !NOT_GUARD.test(s.text)) };
    };
    const walk = (router: string, prefix: string, sure: boolean, above: { at: string; g: Guard }[], path: string[]): void => {
      if (path.includes(router) || this.rawRoutes.length > LIMIT) return;
      const chain = [...above];
      for (const r of (items.get(router) ?? []).sort((a, b) => a.pos - b.pos)) {
        for (const p of r.paths) {
          const full = p === null ? null : clean(prefix + '/' + p);
          if (r.method === 'use') {
            const local = [...chain];
            for (const s of r.steps) {
              const sub = routerOf(s);
              if (sub) walk(sub, full ?? prefix + '/…', sure && r.certain && full !== null, local, [...path, router]);
              else local.push({ at: full ?? '/…', g: guard(s, r.file) });
            }
            continue;
          }
          const last = r.steps.at(-1);
          const shown = full ?? clean(prefix + '/…');
          const on = [...chain.filter((c) => c.at === '/' || shown === c.at || shown.startsWith(c.at + '/')).map((c) => c.g), ...r.steps.slice(0, -1).map((s) => guard(s, r.file))];
          const id = last?.to?.[0]?.[0] ?? (last?.f !== undefined ? this.facts.get(r.file)!.blocks[last.f]!.from : null);
          const method = r.method === 'all' ? 'ALL' : r.method.toUpperCase();
          this.rawRoutes.push({
            key: `${method} ${shown}`, method, path: shown, certain: sure && r.certain && full !== null, file: r.file, line: r.line,
            handler: id ? { id, line: r.line, certain: last?.to?.[0]?.[1] ?? true } : null,
            guards: on,
            start: { ids: last?.to ?? [], block: last?.f !== undefined ? [r.file, last.f] : null },
          });
        }
        // Alt yönlendirici olmayan ara katmanlar, kendilerinden sonraki rotalarda geçerlidir.
        if (r.method === 'use') for (const s of r.steps) if (!routerOf(s)) for (const p of r.paths) chain.push({ at: p === null ? '/…' : clean(prefix + '/' + p), g: guard(s, r.file) });
      }
    };
    for (const id of items.keys()) if (!mounted.has(id)) walk(id, '', apps.has(id) || !known.has(id) ? !id.includes('::') || apps.has(id) : false, [], []);
  }

  // ---- İstekler ----
  private collectSites(): void {
    const callsTo = new Map<string, { file: string; c: Call; certain: boolean }[]>();
    for (const [file, f] of this.facts) for (const c of f.calls) for (const [to, certain] of c.to) { const l = callsTo.get(to) ?? []; l.push({ file, c, certain }); callsTo.set(to, l); }
    const open = (p: Part): p is Exclude<Part, string | null> => typeof p === 'object' && p !== null;
    const fill = (p: Part, args: Arg[]): Part[] => {
      if (!open(p)) return [p];
      const a = args[p.p];
      if (p.k === 'method') return a?.m ?? (a ? [p.d ?? null] : [p.d ?? 'GET']);
      if (p.k) return [null];
      return a?.s ?? [a ? null : (p.d ?? null)];
    };
    const queue: (Site & { depth: number })[] = [];
    for (const [file, f] of this.facts) for (const c of f.calls) if (c.net) for (const m of c.args[0]!.m ?? ['GET']) queue.push({ file, from: c.from, line: c.line, in: c.in, url: c.args[0]!.s ?? [null], method: m, depth: 0 });
    const seen = new Set<string>();
    while (queue.length && this.sites.length < LIMIT) {
      const s = queue.pop()!;
      if (!s.url.some(open) && !open(s.method)) { this.sites.push(s); continue; }
      const key = `${s.from}\n${JSON.stringify([s.url, s.method])}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const users = s.depth < 5 ? (callsTo.get(s.from) ?? []) : [];
      for (const { file, c } of users) {
        const url = s.url.flatMap((p) => fill(p, c.args));
        for (const method of fill(s.method, c.args)) queue.push({ file, from: c.from, line: c.line, in: c.in, url, method, depth: s.depth + 1 });
      }
      if (!users.length) this.sites.push({ ...s, url: s.url.map((p) => (open(p) ? null : p)), method: open(s.method) ? (s.method.d ?? null) : s.method });
    }
    this.sites.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  }

  private match(): void {
    for (const site of this.sites) {
      let url = site.url.map((p) => (typeof p === 'string' ? p : '…')).join('');
      const external = /^(?:https?|wss?):\/\/(?!localhost|127\.0\.0\.1)/i.test(url) || url.startsWith('//');
      url = url.replace(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i, '').replace(/[?#].*$/s, '');
      if (external || !/[^…]/.test(url)) { this.matched.push({ site, url: external ? url : null, external, routes: [] }); continue; }
      const based = url.startsWith('…/'); // `${API}/posts`: sunucunun adresi başka yerde yazılı
      const found: { i: number; rank: number }[] = [];
      this.rawRoutes.forEach((r, i) => {
        if (site.method !== null && r.method !== 'ALL' && r.method !== site.method.toString().toUpperCase()) return;
        let m: number = based ? 0 : matchPath(r.path, url);
        if (based) { const tail = url.slice(1), a = r.path.split('/').filter(Boolean); for (let k = 0; k < a.length && !m; k++) if (matchPath('/' + a.slice(k).join('/'), tail) === 2 && !a[k]!.startsWith(':')) m = 1; }
        if (m) found.push({ i, rank: site.method === null ? 1 : m });
      });
      // Express ilk uyan rotayı çalıştırır.
      const first = found.find((f) => f.rank === 2);
      this.matched.push({ site, url, external: false, routes: first ? [{ i: first.i, certain: true }] : found.slice(0, 4).map((f) => ({ i: f.i, certain: false })) });
    }
  }

  // ---- Gezinme ----
  private blockLinks([file, i]: [string, number]): Link[] { return this.facts.get(file)!.blocks[i]!.to; }
  private within(file: string, inner: number, block: number): boolean {
    for (let b = inner; b >= 0; b = this.facts.get(file)!.blocks[b]!.in) if (b === block) return true;
    return false;
  }
  private isDeferred(file: string, block: number): boolean {
    for (let b = block; b >= 0; b = this.facts.get(file)!.blocks[b]!.in) if (this.deferred.has(`${file}\n${b}`)) return true;
    return false;
  }
  /** Başlangıçtan çağrı zinciriyle ulaşılan kodlar ve onlara nereden gelindiği. */
  private reach(start: Start): Map<string, Hit> {
    const seen = new Map<string, Hit>();
    for (const sureOnly of [true, false]) {
      const queue: string[] = sureOnly ? [] : [...seen.keys()];
      const add = (id: string, prev: string | null, certain: boolean, line: number): void => {
        if (seen.has(id) || (sureOnly && !certain) || !id.includes('#')) return;
        seen.set(id, { prev, certain, line });
        queue.push(id);
      };
      for (const [id, c] of start.ids) add(id, null, c, this.g.symbols.get(id)?.line ?? 1);
      if (start.block) for (const [id, c] of this.blockLinks(start.block)) add(id, null, c, this.facts.get(start.block[0])!.blocks[start.block[1]]!.line);
      for (let q = 0; q < queue.length; q++) {
        const id = queue[q]!, sure = seen.get(id)!.certain;
        for (const e of this.g.uses(id)) {
          if ((e.kind !== 'call' && e.kind !== 'ref' && e.kind !== 'dispatch') || this.skip.has(`${e.from}\n${e.to}`)) continue;
          add(e.to, id, sure && e.certain, e.line);
        }
        for (const b of this.blocksOf.get(id) ?? []) if (!this.isDeferred(...b)) for (const [to, c] of this.blockLinks(b)) add(to, id, sure && c, this.facts.get(b[0])!.blocks[b[1]]!.line);
      }
    }
    return seen;
  }
  /** Bir yer, gezilen kodların içinde mi (olayla çalışan bloklar hariç)? */
  private covers(seen: Map<string, Hit>, start: Start, file: string, from: string, block: number): Hit | null {
    if (start.block && start.block[0] === file && block >= 0 && this.within(file, block, start.block[1])) return { prev: null, certain: true, line: 0 };
    const h = seen.get(from);
    return h && !(block >= 0 && this.isDeferred(file, block)) ? h : null;
  }

  /** HTML'deki `onclick="kaydet()"`: sayfanın yüklediği betiklerdeki üst düzey fonksiyon */
  private global(file: string, name: string): Link[] {
    const loaded = new Set((this.g.results.get(file)?.edges ?? []).map((e) => e.to));
    const all = this.g.named(name).filter((id) => !this.g.symbols.get(id)?.parent && this.g.symbols.get(id)?.kind === 'function');
    const near = all.filter((id) => loaded.has(fileOf(id)));
    return (near.length ? near : all).slice(0, 3).map((id) => [id, near.length === 1]);
  }
  private startOf(file: string, h: Arg): Start { return { ids: h.to ?? (h.names ?? []).flatMap((n) => this.global(file, n)), block: h.f !== undefined ? [file, h.f] : null, ...(h.p !== undefined ? { param: h.p } : {}) }; }

  /** Olaylar; `btn(yazı, fn)` gibi yardımcıların çağrıldığı yerler de ayrı düğme sayılır. */
  private buttons(): Flow['starts'] {
    const labelOf = (l: Listener, c: Call): string | undefined => (l.lp === undefined ? undefined : c.args[l.lp]?.n);
    const out: Flow['starts'] = [];
    const callsTo = new Map<string, { file: string; c: Call }[]>();
    const dom = new Map<string, string>();
    for (const [file, f] of this.facts) {
      for (const c of f.calls) for (const [to] of c.to) { const l = callsTo.get(to) ?? []; l.push({ file, c }); callsTo.set(to, l); }
      for (const d of f.dom ?? []) if (d.text && !dom.has('#' + d.id)) dom.set('#' + d.id, d.text);
    }
    const nice = (l: string): string => (dom.has(l) ? `${dom.get(l)} (${l})` : l);
    const seen = new Set<string>();
    const forward = (fn: string, param: number, l: Listener, label: string, depth: number): void => {
      const key = `${fn}\n${param}\n${l.event}`;
      if (depth > 3 || seen.has(key)) return;
      seen.add(key);
      this.wired.add(`${fn}\n${param}`);
      for (const { file, c } of callsTo.get(fn) ?? []) {
        const h = c.args[param];
        if (!h || (h.f === undefined && !h.to && h.p === undefined)) continue;
        const words = c.args.flatMap((a) => (a.s?.length === 1 && typeof a.s[0] === 'string' && /[\p{L}\p{N}]/u.test(a.s[0]) ? [a.s[0]] : []))[0];
        if (h.f !== undefined) this.deferred.add(`${file}\n${h.f}`);
        const name = words ?? (depth ? undefined : labelOf(l, c));
        if (h.p !== undefined) forward(c.from, h.p, l, name ? nice(name) : label, depth + 1);
        else out.push({ file, l: { from: c.from, line: c.line, event: l.event, label: name ? nice(name) : label }, start: this.startOf(file, h) });
      }
    };
    const bases: { file: string; l: Listener }[] = [];
    for (const [file, f] of this.facts) for (const l of f.listeners) { bases.push({ file, l }); if (l.h.f !== undefined) this.deferred.add(`${file}\n${l.h.f}`); }
    for (const { file, l } of bases) {
      const params = l.h.p !== undefined ? [l.h.p] : l.h.f !== undefined ? this.facts.get(file)!.blocks[l.h.f]!.p : [];
      for (const p of params) forward(l.from, p, l, nice(l.label), 0);
      // Kendi işi olmayıp yalnızca verilen fonksiyonu çağıran olay, verildiği yerlerde sayıldı.
      const only = l.h.f !== undefined && params.length > 0 && callsTo.has(l.from) && !this.facts.get(file)!.blocks[l.h.f]!.to.length;
      if (l.h.p === undefined && !only) out.push({ file, l: { ...l, label: nice(l.label) }, start: this.startOf(file, l.h) });
    }
    return out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.l.line - b.l.line));
  }

  // ---- Rapor ----
  report(): FlowReport {
    if (this.cache) return this.cache;
    const starts = this.starts;
    const requests: Request[] = this.matched.map((m) => ({ id: m.site.from, line: m.site.line, certain: true, method: m.site.method === null ? null : String(m.site.method).toUpperCase(), url: m.url, external: m.external, routes: m.routes.map((r) => ({ key: this.rawRoutes[r.i]!.key, certain: r.certain })), buttons: [] }));
    const buttons: Button[] = starts.map((s, bi) => {
      const seen = this.reach(s.start);
      this.hits.buttons.push(seen);
      const mine: number[] = [];
      this.matched.forEach((m, i) => {
        if (!this.covers(seen, s.start, m.site.file, m.site.from, m.site.in)) return;
        mine.push(i);
        requests[i]!.buttons.push(bi);
      });
      return { id: s.l.from, line: s.l.line, certain: true, event: s.l.event, label: s.l.label, requests: mine };
    });

    const sql = [...this.facts].flatMap(([file, f]) => f.sql.map((q) => ({ file, q })));
    const routes: Route[] = this.rawRoutes.map((r) => {
      const seen = this.reach(r.start);
      this.hits.routes.push(seen);
      const uses = new Map<string, TableUse>();
      for (const { file, q } of sql) {
        const h = this.covers(seen, r.start, file, q.from, q.in);
        if (h) for (const t of q.tables) { const k = `${t.name}\n${t.mode}`, old = uses.get(k); if (!old || (h.certain && !old.certain)) uses.set(k, { ...t, id: q.from, line: q.line, certain: h.certain }); }
      }
      const { start: _s, ...rest } = r;
      return { ...rest, tables: [...uses.values()].sort((a, b) => (a.name < b.name ? -1 : 1)), callers: [], buttons: [] };
    });
    this.matched.forEach((m, i) => {
      for (const r of m.routes) {
        const to = routes[r.i]!;
        to.callers.push({ id: m.site.from, line: m.site.line, certain: r.certain });
        for (const b of requests[i]!.buttons) if (!to.buttons.includes(b)) to.buttons.push(b);
      }
    });

    const tables = new Map<string, TableInfo>();
    const table = (name: string): TableInfo => { let t = tables.get(name); if (!t) tables.set(name, (t = { name, columns: [], uses: [] })); return t; };
    for (const { q } of sql) {
      for (const t of q.tables) table(t.name).uses.push({ ...t, id: q.from, line: q.line, certain: true });
      for (const c of q.columns) if (c.table && c.name !== '*') { const t = table(c.table); if (!t.columns.includes(c.name)) t.columns.push(c.name); }
    }

    const env = new Map<string, Place[]>();
    for (const f of this.facts.values()) for (const e of f.env) env.set(e.name, [...(env.get(e.name) ?? []), { id: e.from, line: e.line, certain: true }]);

    this.cache = { routes, requests, buttons, tables: [...tables.values()].sort((a, b) => (a.name < b.name ? -1 : 1)), env: [...env].map(([name, uses]) => ({ name, uses })).sort((a, b) => (a.name < b.name ? -1 : 1)), warnings: [] };
    this.cache.warnings = this.warn(this.cache, sql);
    return this.cache;
  }
  private warn(r: FlowReport, sql: { file: string; q: Facts['sql'][number] }[]): Warning[] {
    const out: Warning[] = [];
    r.routes.forEach((x, i) => {
      const writes = x.tables.filter((t) => t.mode === 'write');
      // Giriş kontrolü ara katmanda da, işleyicinin kendisinde ya da çağırdığı kodda da olabilir.
      if (writes.length && !x.guards.some((g) => g.blocks) && ![...this.hits.routes[i]!.keys()].some((id) => this.denies(id, 401)))
        out.push({ kind: 'unguarded', what: x.key, id: x.handler?.id ?? x.file, line: x.line, certain: false });
    });
    // Döngü: doğrudan olan kesin, çağrı üzerinden olan olası.
    const queries = new Map<string, string>();
    for (const { q } of sql) {
      const names = [...new Set(q.tables.filter((t) => t.mode !== 'define').map((t) => t.name))].join(', ');
      if (!names) continue;
      if (!queries.has(q.from)) queries.set(q.from, names);
      if (q.loop) out.push({ kind: 'loop', what: names, id: q.from, line: q.loop, certain: true });
    }
    const memo = new Map<string, string | null>();
    const query = (id: string): string | null => {
      if (!memo.has(id)) { let hit: string | null = queries.get(id) ?? null; if (!hit) for (const x of this.reach({ ids: [[id, true]], block: null }).keys()) if (queries.has(x) && this.g.symbols.get(x)?.kind !== 'variable') { hit = queries.get(x)!; break; } memo.set(id, hit); }
      return memo.get(id)!;
    };
    for (const f of this.facts.values()) for (const l of f.loops) {
      const hit = l.to.map(([to]) => query(to)).find((x) => x);
      if (hit && !out.some((o) => o.kind === 'loop' && o.id === l.from && o.line === l.line)) out.push({ kind: 'loop', what: hit, id: l.from, line: l.line, certain: false });
    }
    if (r.routes.length) {
      r.requests.forEach((q) => { if (!q.external && q.url?.startsWith('/') && !q.routes.length) out.push({ kind: 'missing', what: `${q.method ?? '?'} ${q.url}`, id: q.id, line: q.line, certain: false }); });
      // Sayfa adresleri tarayıcıdan açılır; yalnızca veri adresleri sayılır.
      const used = r.requests.some((q) => q.routes.length);
      if (used) r.routes.forEach((x) => { if (!x.callers.length && (x.method !== 'GET' || /^\/api\b/.test(x.path))) out.push({ kind: 'uncalled', what: x.key, id: x.handler?.id ?? x.file, line: x.line, certain: false }); });
    }
    return out;
  }

  /** Karşılığı olan istekler: "yer\nyöntem adres" → rotanın işleyicisi. Kayıttan önceki ve sonraki hâl karşılaştırılır. */
  answered(): Map<string, { id: string; line: number; what: string; target: string; certain: boolean }> {
    const out = new Map<string, { id: string; line: number; what: string; target: string; certain: boolean }>();
    for (const m of this.matched) {
      const r = m.routes[0], what = `${m.site.method ?? '?'} ${m.url}`;
      if (r && m.url) out.set(`${m.site.from}\n${what}`, { id: m.site.from, line: m.site.line, what, target: this.rawRoutes[r.i]!.handler?.id ?? this.rawRoutes[r.i]!.file, certain: r.certain });
    }
    return out;
  }
  /** Bu istek hâlâ kodda mı? */
  asks(key: string): boolean { return this.matched.some((m) => `${m.site.from}\n${m.site.method ?? '?'} ${m.url}` === key); }
  /** Bu koda ulaşan rotalar */
  routesTo(ids: readonly string[]): Route[] {
    const r = this.report();
    return r.routes.filter((x, i) => ids.some((id) => x.handler?.id === id || this.hits.routes[i]!.has(id)));
  }

  /** Sütunu ya da (ad verilmezse) tabloyu kullanan sorgular. `SELECT *` ve hangi tabloya ait olduğu yazmayan sütunlar olasıdır. */
  column(table: string, name: string | null): (Place & { mode: TableMode })[] {
    const out: (Place & { mode: TableMode })[] = [];
    for (const f of this.facts.values()) for (const q of f.sql) {
      if (name === null) { for (const t of q.tables) if (t.name === table) out.push({ id: q.from, line: q.line, certain: true, mode: t.mode }); continue; }
      const best = new Map<TableMode, boolean>();
      const hit = (c: ColumnUse): boolean | null => (c.table === table ? (c.name === name ? true : c.name === '*' ? false : null) : c.table === null && c.name === name && c.among!.includes(table) ? false : null);
      for (const c of q.columns) { const h = hit(c); if (h !== null) best.set(c.mode, (best.get(c.mode) ?? false) || h); }
      for (const [mode, certain] of best) out.push({ id: q.from, line: q.line, certain, mode });
    }
    return out;
  }

  private walkBack(seen: Map<string, Hit>, id: string): FlowStep[] {
    const steps: FlowStep[] = [];
    for (let x: string | null = id; x; ) {
      const h: Hit | undefined = seen.get(x);
      if (!h) break;
      steps.unshift({ kind: 'code', text: x.slice(x.indexOf('#') + 1), id: x, line: this.g.symbols.get(x)?.line ?? h.line, certain: h.certain });
      x = h.prev;
    }
    return steps;
  }
  /** Rotadan tabloya ve (varsa) düğmeden rotaya giden adımlar. */
  path(key: string, button?: number, tableName?: string): FlowStep[] {
    const r = this.report(), i = r.routes.findIndex((x) => x.key === key);
    if (i < 0) return [];
    const route = r.routes[i]!, steps: FlowStep[] = [];
    // Birden çok istek ya da düğme varsa en kısa yol gösterilir.
    let best: { q: Request; b: number | undefined; code: FlowStep[]; sure: boolean } | null = null;
    r.requests.forEach((q, n) => {
      const to = q.routes.find((x) => x.key === key);
      if (!to || (button !== undefined && !q.buttons.includes(button))) return;
      const site = this.matched[n]!.site;
      for (const b of button !== undefined ? [button] : q.buttons.length ? q.buttons : [undefined]) {
        const code = b === undefined ? [] : this.covers(new Map(), this.starts[b]!.start, site.file, site.from, site.in) ? [] : this.walkBack(this.hits.buttons[b]!, q.id);
        const cost = (x: { b: number | undefined; code: FlowStep[]; sure: boolean }): number => (x.b === undefined ? 1000 : 0) + (x.sure ? 0 : 100) + x.code.length;
        const x = { q, b, code, sure: to.certain };
        if (!best || cost(x) < cost(best)) best = x;
      }
    });
    if (best) {
      const { q, b, code, sure } = best as { q: Request; b: number | undefined; code: FlowStep[]; sure: boolean };
      if (b !== undefined) { const x = r.buttons[b]!; steps.push({ kind: 'button', text: x.label || x.event, id: x.id, line: x.line, certain: true }, ...code); }
      steps.push({ kind: 'request', text: `${q.method ?? '?'} ${q.url}`, id: q.id, line: q.line, certain: sure });
    }
    steps.push({ kind: 'route', text: key, id: route.handler?.id ?? route.file, line: route.line, certain: route.certain });
    for (const g of route.guards) if (g.id) steps.push({ kind: 'guard', text: g.text, id: g.id, line: this.g.symbols.get(g.id)?.line ?? 1, certain: true });
    // Adreste adı geçen tablo, sonra yazılan, sonra yakın olan
    const score = (x: TableUse): number => (route.path.toLowerCase().split('/').includes(x.name) ? 0 : 100) + (x.mode === 'write' ? 0 : 10) + Math.min(9, this.walkBack(this.hits.routes[i]!, x.id).length);
    const t = route.tables.filter((x) => !tableName || x.name === tableName).sort((x, y) => score(x) - score(y))[0];
    if (t) {
      steps.push(...this.walkBack(this.hits.routes[i]!, t.id).filter((s) => s.id !== route.handler?.id && !steps.some((x) => x.kind === 'guard' && x.id === s.id)));
      steps.push({ kind: 'table', text: t.name, id: t.id, line: t.line, certain: t.certain });
    }
    return steps;
  }
}
