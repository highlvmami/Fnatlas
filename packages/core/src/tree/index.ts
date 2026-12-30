import type { FileResult } from '../model.ts';
import { readCSharp } from './csharp.ts';
import { readGo } from './go.ts';
import { langOf, type Lang, type Unit } from './ir.ts';
import { load, parse } from './parser.ts';
import { readPython } from './python.ts';
import { World } from './world.ts';

export { langOf, type Lang };
const READ: Record<Lang, (f: string, t: NonNullable<ReturnType<typeof parse>>) => Unit> = { python: readPython, go: readGo, csharp: readCSharp };

/** Python, Go ve C# dosyalarının çözümleyicisi. */
export class Trees {
  private readonly worlds = new Map<Lang, World>();
  private readonly source: (f: string) => string | null;
  /** Bağlantıları bulmak için aynı dildeki bütün dosyaların bir kez okunması gerekir. */
  private todo = new Set<string>();
  private files: string[] = [];
  constructor(source: (f: string) => string | null) {
    this.source = source;
  }
  /** Repodaki dillerin ayrıştırıcılarını yükler. */
  async open(files: Iterable<string>): Promise<void> {
    await load(new Set([...files].flatMap((f) => langOf(f) ?? [])));
  }
  setFiles(all: string[], code: string[]): void {
    const set = new Set(all), was = new Set(this.files);
    this.files = code.filter((f) => langOf(f));
    for (const f of this.files) if (!was.has(f)) this.todo.add(f);
    for (const l of new Set(this.files.map((f) => langOf(f)!))) if (!this.worlds.has(l)) this.worlds.set(l, new World(l, (f) => this.source(f) ?? ''));
    for (const w of this.worlds.values()) { w.setFiles(set); for (const f of [...w.units.keys()]) if (!set.has(f)) w.delete(f); }
  }
  /** Dosyayı yeniden okur. */
  outline(f: string): Unit | null {
    const l = langOf(f)!, text = this.source(f);
    this.todo.delete(f);
    const u = text === null ? null : unitOf(f, text);
    if (u) this.worlds.get(l)!.set(u);
    else this.worlds.get(l)?.delete(f);
    return u;
  }
  /** Henüz okunmamış dosyaları süre dolana kadar okur; kalan sayısını döndürür. */
  prepare(budgetMs = Infinity, lang?: Lang): number {
    const end = performance.now() + budgetMs;
    let left = 0;
    for (const f of [...this.todo]) {
      if (lang && langOf(f) !== lang) continue;
      if (performance.now() > end) left++;
      else this.outline(f);
    }
    return left;
  }
  link(f: string): FileResult | null {
    const l = langOf(f)!, w = this.worlds.get(l);
    this.prepare(Infinity, l);
    return w?.units.has(f) ? w.link(f) : null;
  }
}
export function unitOf(f: string, text: string): Unit | null {
  const l = langOf(f)!, tree = parse(l, text.replace(/^\ufeff/, ' '));
  return tree && READ[l](f, tree);
}
