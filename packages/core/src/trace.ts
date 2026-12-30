import type { Graph } from './graph.ts';
import { nameOf } from './model.ts';
import { shortName } from './names.ts';

/** Hata çıktısının bir satırı. */
export interface Frame {
  raw: string;
  /** Haritadaki yeri; repoda yoksa null. */
  id: string | null;
  file: string | null;
  line: number;
  /** Yol tam eşleşti ve satır, çıktıda yazan fonksiyonun içinde. */
  certain: boolean;
}

const PYTHON = /^\s*File "([^"]+)", line (\d+)(?:, in (.+))?/;
/** `at ad (yol:satır:sütun)`, `ad@yol:satır:sütun` (Firefox, Safari) ve çıplak `yol:satır`. */
const PLACE = /((?:[a-z][\w+.-]*:\/\/[^\s()]*?|(?:[A-Za-z]:)?[^\s():"'<>|*]*(?: [^\s():"'<>|*]+)*?)\.(?:[cm]?[jt]sx?|vue|svelte|py|go|cs|html?))(?:\?[^\s:()]*)?(?::(\d+)(?::\d+)?|\((\d+),\d+\))/i;

/** Hata çıktısını, hatanın çıktığı yer başta olacak biçimde haritadaki yerlere eşler. */
export function trace(graph: Graph, text: string, root = ''): Frame[] {
  const files = [...graph.results.keys()], base = clean(root).replace(/\/$/, '').toLowerCase();
  const out: Frame[] = [];
  let python = false;
  for (const raw of text.slice(0, 200_000).split(/\r?\n/).slice(0, 2000)) {
    const py = PYTHON.exec(raw), m = py ?? PLACE.exec(raw);
    if (!m) continue;
    python ||= !!py;
    const line = Number(m[2] ?? m[3]);
    const before = py ? '' : raw.slice(0, m.index);
    const name = py ? py[3] : (/\bat (?:(?:async|new) )*(?!async \(?$)(.+?) \(?$/.exec(before)?.[1] ?? /^\s*([^\s@]+)@$/.exec(before)?.[1]);
    // `at async D:\a.js` gibi satırlarda ad yoktur; yolun başına karışan sözcükler atılır.
    const where = clean(m[1]!.replace(/^\s*at\s+(?:async\s+)?/, ''));
    const outside = /(?:^|\/)node_modules\/|^node:|^internal\//.test(where) || /\bnode:/.test(raw);
    const hit = outside ? null : find(files, where, base);
    let id = hit && graph.at(hit.file, line), certain = !!hit?.exact;
    const want = name && shortName(name.trim().replace(/ \[as .*\]$/, '').replace(/^(?:Object|Module|exports|Function)\./, ''));
    if (hit && id && want && /^[\w$]+$/.test(want) && !lies(graph, id, want)) {
      // Kod hatadan sonra değişmiş olabilir: aynı dosyada tek bir aynı adlı tanım varsa o alınır.
      const same = graph.named(want).filter((x) => graph.symbols.get(x)?.file === hit.file);
      if (same.length === 1) id = same[0]!;
      certain = false;
    }
    const last = out.at(-1);
    if (last && last.id === id && last.line === line && last.file === (hit?.file ?? null) && id) continue;
    out.push({ raw: raw.trim().slice(0, 300), id: id ?? null, file: hit?.file ?? null, line, certain });
  }
  return python ? out.reverse() : out;
}

/** Bu yer ya da onu saran bir tanım bu adı taşıyor mu? */
function lies(graph: Graph, id: string, name: string): boolean {
  for (let s = graph.symbols.get(id); s; s = s.parent ? graph.symbols.get(s.parent) : undefined) if (shortName(nameOf(s.id).replace(/~\d+$/, '')) === name || s.kind === 'callback') return true;
  return false;
}
const clean = (p: string): string => {
  const plain = p.trim().replace(/^webpack(?:-internal)?:\/\/\/?(?:\([^)]*\)\/)?/i, '').replace(/^file:\/\/\/?/i, '').replace(/^[a-z][\w+.-]+:\/\/[^/]*\//i, '').replace(/^\/?@fs\//, '').replace(/\\/g, '/').replace(/^\.\//, '');
  try {
    return decodeURI(plain);
  } catch {
    return plain;
  }
};
function find(files: string[], where: string, base: string): { file: string; exact: boolean } | null {
  const w = where.toLowerCase().replace(/^\//, ''), b = base.replace(/^\//, '');
  const rel = b && w.startsWith(b + '/') ? w.slice(b.length + 1) : w;
  const same = files.find((f) => f.toLowerCase() === rel);
  if (same) return { file: same, exact: true };
  if (rel !== w) return null; // repo içinde ama haritada yok (atlanmış ya da silinmiş)
  // Başka bilgisayarın yolu ya da sunulan adres: sondan en uzun eşleşme.
  const parts = w.split('/');
  let best: string[] = [], size = 0;
  for (const f of files) {
    const x = f.toLowerCase().split('/');
    let n = 0;
    while (n < x.length && n < parts.length && x[x.length - 1 - n] === parts[parts.length - 1 - n]) n++;
    if (!n || (n < x.length && n < parts.length)) continue; // biri ötekinin sonu olmalı
    if (n > size) (size = n), (best = [f]);
    else if (n === size) best.push(f);
  }
  return best.length === 1 ? { file: best[0]!, exact: false } : null;
}
