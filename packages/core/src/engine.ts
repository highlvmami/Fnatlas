import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Compiler, CompilerFactory } from './compiler.ts';
import { brokenCalls, brokenNames } from './contract.ts';
import { groupFiles, staticRoots } from './config.ts';
import { link, outline, type LinkContext, type Outline } from './extract.ts';
import { ignoredByGit, isCode, isShown, listFiles, type ScanOptions } from './files.ts';
import { Graph } from './graph.ts';
import { linkHtml } from './html.ts';
import { fileOf, nameOf, type FileResult, type Impact } from './model.ts';
import { shortName } from './names.ts';
import type { Stamp, Store } from './store.ts';
import { langOf, Trees, unitOf } from './tree/index.ts';

export interface Progress {
  stage: 'list' | 'outline' | 'link' | 'save';
  done: number;
  total: number;
}
export interface EngineOptions extends ScanOptions {
  createCompiler: CompilerFactory;
  store?: Store;
  /** Önbellekten okur ama sonraki değişiklikleri yazmaz (aynı repo başka bir süreçte de açıkken). */
  ephemeral?: boolean;
  onProgress?: (p: Progress) => void;
}

const isHtml = (f: string): boolean => /\.html?$/i.test(f);
const isConfig = (f: string): boolean => /(?:^|\/)(?:[tj]sconfig[^/]*|package)\.json$|(?:^|\/)go\.mod$/.test(f);
/** Bundan büyük dosyalar çözümlenmez; çoğu üretilmiş koddur. */
const MAX_BYTES = 2 * 1024 * 1024;

export class Engine {
  readonly graph = new Graph();
  private files: string[] = [];
  private known = new Set<string>();
  private readonly stamps = new Map<string, Stamp>();
  private readonly outlines = new Map<string, Outline>();
  private compiler: Compiler | null = null;
  private keep: Store | null;
  private readonly trees = new Trees((f) => this.source(f));
  private roots: string[] = [];
  /** Tanımı değişen dosyaların, sonradan yeniden bakılacak dolaylı kullanıcıları. */
  private pending = new Set<string>();

  readonly root: string;
  private readonly opt: EngineOptions;

  private constructor(root: string, opt: EngineOptions) {
    this.root = root;
    this.opt = opt;
    this.keep = opt.store ?? null;
  }

  get repos(): string[] | null {
    return this.opt.repos ?? null;
  }

  static async open(root: string, opt: EngineOptions): Promise<Engine> {
    const e = new Engine(root, opt);
    await e.scan();
    if (opt.store) e.graph.fix(opt.store.fixes());
    if (opt.ephemeral) e.keep = null;
    return e;
  }

  private stamp(f: string): Stamp | null {
    try {
      const s = statSync(path.join(this.root, f));
      return s.isFile() ? { mtime: s.mtimeMs, size: s.size } : null;
    } catch {
      return null;
    }
  }
  private setFiles(files: string[]): void {
    this.files = files;
    this.known = new Set(files);
    this.roots = staticRoots(files);
    this.trees.setFiles(files, this.codeFiles());
  }
  private codeFiles(): string[] {
    return this.files.filter((f) => isCode(f) && (this.stamps.get(f)?.size ?? 0) <= MAX_BYTES);
  }
  private groups = () => groupFiles(this.root, this.files.filter((f) => !isCode(f) || (this.stamps.get(f)?.size ?? 0) <= MAX_BYTES));

  private async scan(): Promise<void> {
    const report = this.opt.onProgress ?? (() => {});
    report({ stage: 'list', done: 0, total: 0 });
    const files = await listFiles(this.root, this.opt);
    for (const f of files) this.stamps.set(f, this.stamp(f) ?? { mtime: 0, size: 0 });
    await this.trees.open(files);
    this.setFiles(files);

    const cached = this.opt.store?.load() ?? new Map<string, { result: FileResult; stamp: Stamp }>();
    const stale = this.files.filter((f) => {
      const c = cached.get(f)?.stamp, s = this.stamps.get(f)!;
      return !c || c.mtime !== s.mtime || c.size !== s.size;
    });
    const gone = [...cached.keys()].filter((f) => !this.known.has(f));
    const complete = this.opt.store?.meta('complete') === '1';
    // Dosya listesi ya da ayarlar değiştiyse adres çözümü de değişebilir; en güvenlisi baştan taramaktır.
    const listChanged = gone.some((f) => isCode(f) || isConfig(f)) || stale.some((f) => !cached.has(f) || isConfig(f));
    if (complete && !listChanged) {
      for (const f of this.files) this.graph.set(cached.get(f)!.result);
      if (stale.length) this.relink(stale, true);
      return;
    }
    this.opt.store?.setMeta('complete', '0');
    this.start();
    const code = this.codeFiles();
    code.forEach((f, i) => {
      if (langOf(f)) this.introduce(f);
      else this.outlineOf(f);
      if (i % 25 === 0) report({ stage: 'outline', done: i, total: code.length });
    });
    code.forEach((f, i) => {
      const o = this.outlines.get(f);
      this.graph.set(o ? link(o, this.context()) : ((langOf(f) && this.trees.link(f)) || this.plain(f)));
      this.release(o);
      if (i % 25 === 0) report({ stage: 'link', done: i, total: code.length });
    });
    for (const f of this.files) if (!this.graph.results.has(f)) this.graph.set(this.plain(f));
    report({ stage: 'save', done: 0, total: 0 });
    this.opt.store?.save(this.files.map((f) => ({ result: this.graph.results.get(f)!, stamp: this.stamps.get(f)! })), [], true);
    this.opt.store?.setMeta('complete', '1');
  }

  /** Derleyiciyi hazırlar; önbellekten açıldıysa ilk kayıtta beklememek için arka planda çağrılır. */
  start(): void {
    if (!this.compiler && this.files.some((f) => isCode(f) && !langOf(f))) this.compiler = this.opt.createCompiler(this.root, this.groups());
  }

  /** İlk kayıttaki etkinin hızlı bulunması için derleyiciyi önden çalıştırır. */
  warm(): void {
    this.trees.prepare();
    if (this.compiler) return;
    this.start();
    const f = this.codeFiles().find((x) => !langOf(x));
    if (f) this.compiler!.ast(f);
  }

  private release(o: Outline | null | undefined): void {
    if (o) {
      o.candidates = [];
      o.imports = [];
      o.globs = [];
    }
  }
  private plain(f: string): FileResult {
    const size = this.stamps.get(f)?.size ?? 0;
    let text = '';
    try {
      if (size <= MAX_BYTES) text = readFileSync(path.join(this.root, f), 'utf8');
    } catch {
      /* dosya o sırada silinmiş olabilir */
    }
    if (isHtml(f)) return linkHtml(f, text, this.roots, (x) => this.known.has(x));
    let lines = 1;
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lines++;
    return { file: { path: f, lines, analyzed: false, unresolved: 0 }, symbols: [], edges: [], bodyHash: '', props: [] };
  }
  /** Python, Go ve C#: dosyayı okuyup sembollerini tanıtır. */
  private introduce(f: string): void {
    const u = this.trees.outline(f);
    if (u) this.graph.declare({ path: f, lines: u.lines, analyzed: true, unresolved: 0 }, u.symbols, []);
  }
  private outlineOf = (f: string): Outline | null => {
    const have = this.outlines.get(f);
    if (have) return have;
    const ast = this.known.has(f) && isCode(f) && !langOf(f) ? this.compiler!.ast(f) : null;
    if (!ast) return null;
    const o = outline(f, ast, this.compiler!.K);
    this.outlines.set(f, o);
    if (!this.graph.results.get(f)?.bodyHash) this.graph.declare({ path: f, lines: o.lines, analyzed: true, unresolved: 0 }, o.symbols, o.props);
    return o;
  };
  private context = (): LinkContext => ({
    compiler: this.compiler!,
    outlineOf: this.outlineOf,
    hasFile: (f) => this.known.has(f),
    files: () => this.known,
    named: this.graph.named,
    reachable: this.graph.reachable,
    symbol: (id) => this.graph.symbols.get(id),
    childrenOf: this.graph.childrenOf,
  });

  private analyze(files: string[]): void {
    const other = files.filter((f) => langOf(f) && isCode(f) && this.known.has(f));
    for (const f of other) this.introduce(f);
    for (const f of other) this.graph.set(this.trees.link(f) ?? this.plain(f));
    const fresh = files.filter((f) => isCode(f) && !langOf(f) && this.known.has(f));
    for (const f of fresh) this.outlines.delete(f);
    const outlines = fresh.map((f) => {
      const ast = this.compiler!.ast(f);
      const o = ast && outline(f, ast, this.compiler!.K);
      if (o) {
        this.outlines.set(f, o);
        this.graph.declare({ path: f, lines: o.lines, analyzed: true, unresolved: 0 }, o.symbols, o.props);
      }
      return o;
    });
    const ctx = fresh.length ? this.context() : null!;
    fresh.forEach((f, i) => {
      const o = outlines[i];
      this.graph.set(o ? link(o, ctx) : this.plain(f));
      this.release(o);
    });
    for (const f of files) if (!isCode(f) && this.known.has(f)) this.graph.set(this.plain(f));
  }

  private relink(files: string[], started = false): void {
    const had = !!this.compiler;
    if (!had) this.start();
    if (had && !started) this.compiler!.update({ changed: files, created: [], deleted: [] }, this.groups());
    this.analyze(files);
    this.opt.store?.save(files.filter((f) => this.known.has(f)).map((f) => ({ result: this.graph.results.get(f)!, stamp: this.stamps.get(f)! })), []);
  }

  /**
   * Diskte değişen dosyaları işler ve etkisini döndürür. Anlamlı bir değişiklik yoksa null.
   * Önce değişen dosyalar, sonra settle() ile dolaylı kullanıcıları yenilenir.
   */
  async apply(paths: string[]): Promise<{ impact: Impact | null; files: string[] }> {
    const t = performance.now();
    this.start();
    const rel = [...new Set(paths.map((p) => p.replace(/\\/g, '/')))].filter(isShown);
    const maybeNew = rel.filter((f) => !this.known.has(f) && existsSync(path.join(this.root, f)));
    const ignored = await ignoredByGit(this.root, maybeNew, this.opt.repos);
    const allowed = new Set(maybeNew.length ? await listFiles(this.root, this.opt) : []);
    const created = maybeNew.filter((f) => !ignored.has(f) && allowed.has(f));
    const deleted: string[] = [], changed: string[] = [];
    for (const f of rel) {
      if (!this.known.has(f)) continue;
      const s = this.stamp(f);
      if (!s) deleted.push(f);
      else {
        const old = this.stamps.get(f);
        if (!old || old.mtime !== s.mtime || old.size !== s.size) changed.push(f);
        this.stamps.set(f, s);
      }
    }
    if (!created.length && !deleted.length && !changed.length) return { impact: null, files: [] };

    const wired = changed.concat(deleted).some((f) => { const x = this.graph.results.get(f)?.facts; return !!x && (x.routes.length > 0 || x.routers.length > 0); }) ? this.graph.flow().answered() : null;
    const before = new Map<string, FileResult>();
    for (const f of [...changed, ...deleted]) before.set(f, this.graph.results.get(f)!);
    // Silinen sembollerin eski kullanıcıları, bağlantılar kopmadan önce alınır.
    const oldUsers = new Map<string, string[]>();
    for (const r of before.values()) for (const s of [r.file.path, ...r.symbols.map((x) => x.id)]) oldUsers.set(s, this.graph.usedBy(s).filter((e) => e.kind !== 'import').map((e) => e.from));

    for (const f of created) this.stamps.set(f, this.stamp(f) ?? { mtime: 0, size: 0 });
    if (created.length || deleted.length) this.setFiles([...this.files.filter((f) => !deleted.includes(f)), ...created].sort());
    if (this.compiler) this.compiler.update({ changed, created, deleted }, this.groups());
    else this.start();
    const importers = this.graph.importers([...changed, ...deleted], true);
    // Go ve C#'ta kullanan dosya içe aktarma satırı yazmayabilir.
    for (const [id, from] of oldUsers) if (langOf(fileOf(id))) for (const u of from) importers.add(fileOf(u));
    for (const f of deleted) {
      this.graph.delete(f);
      this.outlines.delete(f);
      this.stamps.delete(f);
    }
    this.analyze([...changed, ...created]);

    const diff: Impact['changed'] = [];
    const orphans = new Set<string>();
    for (const f of [...changed, ...created, ...deleted]) {
      const a = before.get(f), b = this.graph.results.get(f);
      const old = new Map(a?.symbols.map((s) => [s.id, s.hash]));
      for (const s of b?.symbols ?? []) {
        const h = old.get(s.id);
        if (h === undefined) diff.push({ id: s.id, change: 'added' });
        else if (h !== s.hash) diff.push({ id: s.id, change: 'changed' });
        old.delete(s.id);
      }
      for (const id of old.keys()) {
        diff.push({ id, change: 'removed' });
        for (const u of oldUsers.get(id) ?? []) if (this.graph.has(u)) orphans.add(u);
      }
      if (!a) diff.push({ id: f, change: 'added' });
      else if (!b) diff.push({ id: f, change: 'removed' });
      else if (a.bodyHash !== b.bodyHash) diff.push({ id: f, change: 'changed' });
    }
    const lostSymbols = [...before.values()].flatMap((x) => x.symbols).filter((x) => !this.graph.symbols.has(x.id));
    const shape = diff.some((d) => d.change !== 'changed') || changed.some((f) => String(before.get(f)?.props) !== String(this.graph.results.get(f)?.props));
    // Bir dildeki değişiklik öbür dillerin adreslerini etkilemez.
    const families = new Set([...changed, ...created, ...deleted].flatMap((f) => (isCode(f) ? [langOf(f)] : /go\.mod$/.test(f) ? ['go' as const] : isConfig(f) ? [null] : [])));
    const configs = [...changed, ...created, ...deleted].some(isConfig);
    this.pending = new Set([...this.pending, ...importers, ...(shape || configs ? this.codeFiles().filter((f) => families.has(langOf(f))) : [])]);
    for (const f of [...changed, ...created, ...deleted]) this.pending.delete(f);
    // Adı eklenen ya da silinen bir şeyi içinde geçiren kullanıcılar hemen, gerisi arka planda yenilenir.
    const names = [...new Set(diff.flatMap((d) => (d.change === 'changed' || !d.id.includes('#') ? [] : [shortName(nameOf(d.id).replace(/~\d+$/, ''))])))];
    const fresh = new Set([...changed, ...created]);
    const near = names.length
      ? [...new Set([...[...orphans].map(fileOf), ...this.graph.importers(fresh, false)])]
          .filter((f) => isCode(f) && this.known.has(f) && !fresh.has(f))
          .filter((f) => { const text = this.source(f) ?? ''; return names.some((n) => text.includes(n)); })
          .slice(0, 40)
      : [];
    if (near.length) this.analyze(near);

    const seeds = diff.filter((d) => d.change !== 'removed').map((d) => d.id);
    const items = this.graph.impact(seeds);
    const have = new Set(items.map((i) => i.id));
    const lost = this.graph.impact([...orphans]).filter((i) => !have.has(i.id));
    const removed = diff.filter((d) => d.change === 'removed').map((d) => d.id);
    for (const i of lost) items.push({ ...i, depth: i.depth + 1, via: i.via ?? removed.find((r) => oldUsers.get(r)?.includes(i.id)) ?? null });

    const touched = [...new Set([...changed, ...created, ...near])];
    this.keep?.save(touched.map((f) => ({ result: this.graph.results.get(f)!, stamp: this.stamps.get(f)! })), deleted);
    if (!diff.length) return { impact: null, files: [...touched, ...deleted] };
    const broken = [...brokenCalls(this.graph, [...before.values()].flatMap((x) => x.symbols)), ...brokenNames(this.graph, lostSymbols, (f) => this.source(f))];
    if (wired) {
      const now = this.graph.flow().answered(), mine = new Set([...changed, ...created, ...deleted]);
      // İsteğin kendisi de değiştiyse kırılma değil, yeni istektir.
      for (const [k, x] of wired) if (!now.has(k) && this.graph.has(x.id) && this.graph.flow().asks(k) && !mine.has(fileOf(x.id))) broken.push({ id: x.id, line: x.line, target: x.target, reason: 'route', what: x.what, certain: x.certain });
    }
    const draft = { time: Date.now(), files: [...changed, ...created, ...deleted], changed: diff, items, ...(broken.length ? { broken } : {}), ms: Math.round(performance.now() - t) };
    return { impact: this.keep?.addImpact(draft) ?? { ...draft, id: 0 }, files: [...touched, ...deleted] };
  }

  /** Türü dolaylı yoldan değişmiş olabilecek dosyaları parça parça yeniler. Bağlantısı değişenleri döndürür. */
  settle(budgetMs = 120): { files: string[]; left: number } {
    const end = performance.now() + budgetMs;
    const files: string[] = [];
    while (this.pending.size && performance.now() < end) {
      const f = this.pending.values().next().value!;
      this.pending.delete(f);
      if (!this.known.has(f) || !isCode(f)) continue;
      const old = JSON.stringify(this.graph.results.get(f)?.edges);
      this.analyze([f]);
      if (JSON.stringify(this.graph.results.get(f)?.edges) !== old) files.push(f);
    }
    if (files.length) this.keep?.save(files.map((f) => ({ result: this.graph.results.get(f)!, stamp: this.stamps.get(f)! })), []);
    return { files, left: this.pending.size };
  }

  /** Diskle haritanın farkı. Klasör taşıma ve kaçırılan bildirimler için. */
  async changedOnDisk(): Promise<string[]> {
    const now = new Set(await listFiles(this.root, this.opt));
    return [...new Set([...now, ...this.known])].filter((f) => {
      const a = this.stamps.get(f), b = now.has(f) ? this.stamp(f) : null;
      return !a || !b || a.mtime !== b.mtime || a.size !== b.size;
    });
  }

  /** Diskte olmayan metinlerin (ör. git'teki eski hâlin) sembolleri. Geçici klasörde yalnızca sözdizimi okunur. */
  outlineTexts(texts: Map<string, string>): Map<string, Pick<FileResult, 'symbols' | 'bodyHash'>> {
    const out = new Map<string, Pick<FileResult, 'symbols' | 'bodyHash'>>();
    if (!texts.size) return out;
    const dir = mkdtempSync(path.join(realpathSync(os.tmpdir()), 'fnatlas-eski-'));
    let compiler: Compiler | null = null;
    try {
      for (const [f, t] of texts) {
        if (langOf(f)) { const u = unitOf(f, t); if (u) out.set(f, { symbols: u.symbols, bodyHash: u.bodyHash }); continue; }
        mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        writeFileSync(path.join(dir, f), t);
      }
      const ts = [...texts.keys()].filter((f) => !langOf(f));
      if (ts.length) compiler = this.opt.createCompiler(dir, groupFiles(dir, ts));
      for (const f of ts) {
        if (!compiler) break;
        const ast = compiler.ast(f);
        if (!ast) continue;
        const o = outline(f, ast, compiler.K);
        out.set(f, { symbols: o.symbols.map(({ ranges: _r, hasBody: _h, ...x }) => x), bodyHash: o.bodyHash });
      }
    } finally {
      compiler?.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
    return out;
  }

  /** Kod önizlemesi. Yalnızca haritadaki dosyalar okunabilir. */
  source(file: string): string | null {
    if (!this.known.has(file) || (this.stamps.get(file)?.size ?? 0) > MAX_BYTES) return null;
    try {
      return readFileSync(path.join(this.root, file), 'utf8');
    } catch {
      return null;
    }
  }
  close(): void {
    this.compiler?.close();
    this.compiler = null;
    this.opt.store?.close();
  }
}
