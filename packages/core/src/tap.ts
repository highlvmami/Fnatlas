// Çalışan programdan hangi fonksiyonların çalıştığını toplar. V8'in sayaçlarını ve örnekleyicisini kullanır;
// bunlar değişken değeri vermez, programın kaynağı da değiştirilmez.

/** Cevap aynı anda da gelebilir (program içinden) sonra da (tarayıcıdan). */
export type Post = (method: string, params: Record<string, unknown>, done: (result: any) => void) => void;
/** Kodda bir fonksiyon: [dosya, satır, ad]. Dosyanın kendi üst düzey kodunda satır 0'dır. */
export type Spot = [file: string, line: number, name: string];
export interface Batch {
  /** Date.now() */
  at: number;
  hits: [...Spot, count: number][];
  /** Örneklerde görülen doğrudan çağrılar ve kaç örnekte görüldükleri. */
  calls: [from: Spot, to: Spot, samples: number][];
  /** Örneklemeyle tahmin edilen süreler, ms: toplam ve kendi içinde. */
  times: [...Spot, total: number, own: number][];
}
export interface TapOptions {
  post: Post;
  emit: (b: Batch) => void;
  /** Betik adresinden repodaki dosya; repoda değilse null. text: çalışan kaynak, mapped: kaynak haritasından gelen bir ad. */
  locate: (url: string, text: string | null, mapped: boolean) => string | null;
  /** Bu adres ilgilendiriyor olabilir mi? Kaynağı okunmadan önce sorulur. */
  wanted: (url: string) => boolean;
  /** Ayrı dosyadaki kaynak haritası. */
  read?: (url: string, done: (text: string | null) => void) => void;
}
interface Script {
  id: string;
  url: string;
  mapUrl: string;
  loaded: boolean;
  starts: number[];
  /** Haritasızsa dosyanın kendisi. */
  file: string | null;
  map: { files: (string | null)[]; lines: number[][][] } | null;
}

const DIGITS = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]));
/** Kaynak haritasının "mappings" alanı: üretilen satır → [sütun, dosya, satır]. */
export function mappings(text: string): number[][][] {
  let src = 0, line = 0;
  return text.split(';').map((row) => {
    let col = 0;
    const out: number[][] = [];
    for (const seg of row ? row.split(',') : []) {
      const n: number[] = [];
      let value = 0, shift = 0;
      for (const c of seg) {
        const d = DIGITS.get(c) ?? 0;
        value += (d & 31) * 2 ** shift;
        if (d & 32) shift += 5;
        else (n.push(value % 2 ? -Math.floor(value / 2) : value / 2), (value = shift = 0));
      }
      col += n[0] ?? 0;
      if (n.length < 4) continue;
      out.push([col, (src += n[1]!), (line += n[2]!)]);
    }
    return out;
  });
}
const last = <T>(list: T[], ok: (x: T) => boolean): number => {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ok(list[mid]!)) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
};
const absolute = (url: string, base: string): string => {
  try {
    return new URL(url, base).href;
  } catch {
    return url;
  }
};

export class Tap {
  private readonly o: TapOptions;
  private readonly scripts = new Map<string, Script>();
  private busy = false;
  constructor(o: TapOptions) {
    this.o = o;
  }
  /** Debugger.scriptParsed olayı. */
  parsed(p: { scriptId: string; url: string; sourceMapURL?: string }): void {
    if (p.url && this.o.wanted(p.url)) this.scripts.set(p.scriptId, { id: p.scriptId, url: p.url, mapUrl: p.sourceMapURL ?? '', loaded: false, starts: [], file: null, map: null });
  }
  start(done: () => void = () => {}): void {
    const steps: [string, Record<string, unknown>][] = [
      ['Debugger.enable', {}],
      ['Debugger.setSkipAllPauses', { skip: true }], // koddaki "debugger" satırı programı durdurmasın
      ['Profiler.enable', {}],
      ['Profiler.setSamplingInterval', { interval: 500 }],
      ['Profiler.startPreciseCoverage', { callCount: true, detailed: false }],
      ['Profiler.start', {}],
    ];
    const next = (i: number): void => (i < steps.length ? this.o.post(...steps[i]!, () => next(i + 1)) : done());
    next(0);
  }
  /** Son sorudan beri çalışanları yollar. full: örnekler de okunur. */
  tick(full: boolean, done: () => void = () => {}): void {
    if (this.busy) return done();
    this.busy = true;
    const at = Date.now(), b: Batch = { at, hits: [], calls: [], times: [] };
    const end = (): void => {
      this.busy = false;
      if (b.hits.length || b.times.length) this.o.emit(b);
      done();
    };
    this.o.post('Profiler.takePreciseCoverage', {}, (r) => {
      const ran = ((r?.result ?? []) as { scriptId: string; functions: { functionName: string; ranges: { startOffset: number; count: number }[] }[] }[]).filter((s) => this.scripts.has(s.scriptId) && s.functions.some((f) => f.ranges[0]!.count > 0));
      this.load(ran.map((s) => s.scriptId), () => {
        const sum = new Map<string, [...Spot, number]>();
        for (const s of ran) {
          const script = this.scripts.get(s.scriptId)!;
          s.functions.forEach((f, i) => {
            const { startOffset, count } = f.ranges[0]!;
            if (!count) return;
            const line = last(script.starts, (x) => x <= startOffset), spot = i === 0 && !f.functionName && !startOffset ? this.whole(script) : this.spot(script, line, startOffset - script.starts[line]!, f.functionName);
            if (!spot) return;
            const k = spot.join('\n'), have = sum.get(k);
            if (have) have[3] += count;
            else sum.set(k, [...spot, count]);
          });
        }
        b.hits = [...sum.values()];
        if (!full) return end();
        this.o.post('Profiler.stop', {}, (p) => this.o.post('Profiler.start', {}, () => this.samples(p?.profile, b, end)));
      });
    });
  }
  private samples(p: { nodes: { id: number; callFrame: { functionName: string; scriptId: string; lineNumber: number; columnNumber: number }; children?: number[] }[]; samples?: number[]; timeDeltas?: number[] } | undefined, b: Batch, end: () => void): void {
    if (!p) return end();
    this.load(p.nodes.map((n) => n.callFrame.scriptId), () => {
      const own = new Map<number, number>(), count = new Map<number, number>(), nodes = new Map(p.nodes.map((n) => [n.id, n])), deltas = p.timeDeltas ?? [];
      // i. örneğin süresi, bir sonraki örneğe kadar geçen süredir.
      (p.samples ?? []).forEach((id, i) => (own.set(id, (own.get(id) ?? 0) + Math.max(0, deltas[i + 1] ?? 0) / 1000), count.set(id, (count.get(id) ?? 0) + 1)));
      const times = new Map<string, [...Spot, number, number]>(), calls = new Map<string, [Spot, Spot, number]>();
      const key = (s: Spot): string => s.join('\n');
      const walk = (id: number, parent: Spot | null, above: ReadonlySet<string>): [ms: number, samples: number] => {
        const n = nodes.get(id)!, f = n.callFrame, script = this.scripts.get(f.scriptId);
        const spot = !script ? null : !f.functionName && f.lineNumber <= 0 && f.columnNumber <= 0 ? this.whole(script) : this.spot(script, f.lineNumber, f.columnNumber, f.functionName);
        const k = spot && key(spot), inside = k && !above.has(k) ? new Set([...above, k]) : above;
        let ms = own.get(id) ?? 0, seen = count.get(id) ?? 0;
        for (const c of n.children ?? []) { const [m, s] = walk(c, spot, inside); (ms += m), (seen += s); }
        if (spot && k && seen) {
          const t = times.get(k) ?? [...spot, 0, 0] as [...Spot, number, number];
          if (!above.has(k)) t[3] += ms; // kendini çağıran fonksiyonun süresi iki kez sayılmaz
          t[4] += own.get(id) ?? 0;
          times.set(k, t);
          if (parent && key(parent) !== k) {
            const e = `${key(parent)}\n\n${k}`, c = calls.get(e) ?? [parent, spot, 0] as [Spot, Spot, number];
            c[2] += seen;
            calls.set(e, c);
          }
        }
        return [ms, seen];
      };
      if (p.nodes[0]) walk(p.nodes[0].id, null, new Set());
      b.times = [...times.values()];
      b.calls = [...calls.values()];
      end();
    });
  }

  private whole(s: Script): Spot | null {
    const file = s.map ? (s.map.files.length === 1 ? s.map.files[0]! : null) : s.file;
    return file ? [file, 0, ''] : null;
  }
  private spot(s: Script, line: number, col: number, name: string): Spot | null {
    if (!s.map) return s.file ? [s.file, line + 1, name] : null;
    const row = s.map.lines[line] ?? [], seg = row[Math.max(0, last(row, (x) => x[0]! <= col))], file = seg && s.map.files[seg[1]!];
    return file ? [file, seg[2]! + 1, name] : null;
  }
  private load(ids: string[], done: () => void): void {
    const todo = [...new Set(ids)].flatMap((id) => { const s = this.scripts.get(id); return s && !s.loaded ? [s] : []; });
    let left = todo.length;
    if (!left) return done();
    for (const s of todo) {
      s.loaded = true;
      const ok = (): void => void (--left || done());
      this.o.post('Debugger.getScriptSource', { scriptId: s.id }, (r) => {
        const text = typeof r?.scriptSource === 'string' ? (r.scriptSource as string) : null;
        s.starts = [0];
        if (text) for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) s.starts.push(i + 1);
        const use = (json: string | null): void => {
          try {
            const m = JSON.parse(json!) as { sources: string[]; sourcesContent?: (string | null)[]; sourceRoot?: string; mappings: string };
            s.map = { files: m.sources.map((x, i) => this.o.locate(absolute((m.sourceRoot ? m.sourceRoot.replace(/\/?$/, '/') : '') + x, s.url), m.sourcesContent?.[i] ?? null, true)), lines: mappings(m.mappings) };
          } catch {
            s.file = this.o.locate(s.url, text, false);
          }
          ok();
        };
        const data = /^data:[^,]*?(;base64)?,(.*)$/s.exec(s.mapUrl);
        if (data) use(data[1] ? new TextDecoder().decode(Uint8Array.from(atob(data[2]!), (c) => c.charCodeAt(0))) : decodeURIComponent(data[2]!));
        else if (s.mapUrl && this.o.read) this.o.read(absolute(s.mapUrl, s.url), use);
        else use(null);
      });
    }
  }
}
