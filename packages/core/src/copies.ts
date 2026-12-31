import type { Lexed } from './lex.ts';

export interface Place {
  file: string;
  line: number;
  endLine: number;
}
export interface Copy {
  places: Place[];
  lines: number;
  tokens: number;
  /** true: adlar ve metinler de aynı; false: yapısı aynı, adları ya da metinleri değişmiş ("benzer"). */
  certain: boolean;
}

/** Parmak izinin baktığı sözcük sayısı ve seçim penceresi: en az GRAM + WINDOW - 1 sözcüklük kopyalar kaçmaz. */
const GRAM = 24, WINDOW = 17;
const MIN_TOKENS = 50, MIN_LINES = 6;

/**
 * Kopyalanmış kod parçaları (winnowing). Adlar, metinler ve sayılar silinerek aranır;
 * bulunan parça sözcük sözcük doğrulanır ve ad değişiklikleri tutarlıysa kabul edilir.
 */
export function copies(files: Map<string, Lexed>): Copy[] {
  const names = [...files.keys()].sort(), code = new Map<string, number>();
  const id = (s: string): number => { let n = code.get(s); if (n === undefined) code.set(s, (n = code.size + 1)); return n; };
  const closers = new Set(['}', ')', ']', ';', ','].map(id));
  const units = names.map((f) => {
    const l = files.get(f)!, keep: number[] = [];
    // İçe aktarma satırları her dosyada benzer durur, kopya sayılmaz.
    let skip = 0;
    for (let i = 0; i < l.text.length; i++) {
      if (l.line[i] !== l.line[i - 1] && (/^(?:import|using|package)$/.test(l.text[i]!) || (l.text[i] === 'from' && l.name[i + 1]))) skip = l.line[i]!;
      if (l.line[i] !== skip) keep.push(i);
    }
    return { file: f, line: keep.map((i) => l.line[i]!), text: keep.map((i) => id(l.text[i]!)), shape: keep.map((i) => (l.name[i] ? 0 : id(l.text[i]!))), name: keep.map((i) => l.name[i]!), said: keep.map((i) => (l.raw.has(i) ? id('=' + l.raw.get(i)!) : 0)) };
  });
  const spots = new Map<number, [number, number][]>();
  units.forEach((u, n) => {
    const hashes: number[] = [];
    for (let i = 0; i + GRAM <= u.shape.length; i++) {
      let h = 2166136261;
      for (let j = i; j < i + GRAM; j++) h = Math.imul(h ^ u.shape[j]!, 16777619) ^ (h >>> 13);
      hashes.push(h >>> 0);
    }
    let last = -1;
    for (let i = 0; i < hashes.length; i++) {
      let min = i;
      for (let j = i; j < Math.min(hashes.length, i + WINDOW); j++) if (hashes[j]! <= hashes[min]!) min = j;
      if (min === last) continue;
      last = min;
      const at = spots.get(hashes[min]!);
      if (at) at.push([n, min]);
      else spots.set(hashes[min]!, [[n, min]]);
    }
  });
  interface Match { a: number; b: number; i: number; j: number; n: number; certain: boolean }
  const found: Match[] = [], done = new Map<string, number>();
  for (const list of spots.values()) {
    if (list.length < 2 || list.length > 40) continue; // çok yinelenen biçim kopya değil, kalıptır
    for (let x = 0; x < list.length; x++)
      for (let y = x + 1; y < list.length; y++) {
        const [a, p] = list[x]!, [b, q] = list[y]!, A = units[a]!, B = units[b]!, key = `${a} ${b} ${q - p}`;
        if ((done.get(key) ?? -1) >= p) continue;
        let i = p, j = q;
        while (i > 0 && j > 0 && A.shape[i - 1] === B.shape[j - 1] && (a !== b || i - 1 + (q - p) > p)) (i--, j--);
        let n = p - i;
        while (i + n < A.shape.length && j + n < B.shape.length && A.shape[i + n] === B.shape[j + n] && (a !== b || i + n < j)) n++;
        done.set(key, i + n);
        // Yarım satırlar atılır.
        while (n && i > 0 && A.line[i] === A.line[i - 1]) (i++, j++, n--);
        while (n && j > 0 && B.line[j] === B.line[j - 1]) (i++, j++, n--);
        while (n && i + n < A.line.length && A.line[i + n] === A.line[i + n - 1]) n--;
        while (n && j + n < B.line.length && B.line[j + n] === B.line[j + n - 1]) n--;
        // Önceki fonksiyonun kapanışı parçaya girmez.
        for (;;) {
          let k = 0;
          while (k < n && A.line[i + k] === A.line[i] && closers.has(A.text[i + k]!)) k++;
          if (!k || k >= n || A.line[i + k] === A.line[i]) break;
          (i += k), (j += k), (n -= k);
        }
        const judged = judge(A, B, i, j, n);
        if (judged !== null) found.push({ a, b, i, j, n, certain: judged });
      }
  }
  // Aynı parçanın bütün yerleri tek grupta toplanır.
  const groups: { places: { u: number; from: number; to: number }[]; n: number; certain: boolean }[] = [];
  const near = (x: { u: number; from: number; to: number }, y: { u: number; from: number; to: number }): boolean => x.u === y.u && Math.min(x.to, y.to) - Math.max(x.from, y.from) > 0.7 * Math.max(x.to - x.from, y.to - y.from);
  const inside = (x: { u: number; from: number; to: number }, y: { u: number; from: number; to: number }): boolean => x.u === y.u && x.from >= y.from && x.to <= y.to;
  for (const m of found.sort((x, y) => y.n - x.n || x.a - y.a || x.i - y.i || x.b - y.b || x.j - y.j)) {
    const one = { u: m.a, from: m.i, to: m.i + m.n }, two = { u: m.b, from: m.j, to: m.j + m.n };
    if (groups.some((g) => g.places.some((p) => inside(one, p)) && g.places.some((p) => inside(two, p)))) continue;
    const g = groups.find((x) => x.places.some((p) => near(p, one)) || x.places.some((p) => near(p, two)));
    if (!g) groups.push({ places: [one, two], n: m.n, certain: m.certain });
    else {
      for (const p of [one, two]) if (!g.places.some((o) => o.u === p.u && o.from < p.to && p.from < o.to)) g.places.push(p);
      g.certain &&= m.certain;
    }
  }
  const all = groups.map((g) => {
    const places = g.places.map((p) => ({ file: units[p.u]!.file, line: units[p.u]!.line[p.from]!, endLine: units[p.u]!.line[p.to - 1]! })).sort((x, y) => (x.file < y.file ? -1 : x.file > y.file ? 1 : x.line - y.line));
    return { places, lines: Math.min(...places.map((p) => p.endLine - p.line + 1)), tokens: g.n, certain: g.certain };
  }).sort((x, y) => y.lines * (y.places.length - 1) - x.lines * (x.places.length - 1) || (x.places[0]!.file < y.places[0]!.file ? -1 : 1));
  // İç içe bulunan parçalardan yalnızca büyüğü kalır.
  const out: Copy[] = [];
  const covers = (p: Place, q: Place): boolean => p.file === q.file && Math.min(p.endLine, q.endLine) - Math.max(p.line, q.line) + 1 > (q.endLine - q.line + 1) / 3;
  for (const c of all) if (!c.places.every((q) => out.some((o) => o.places.some((p) => covers(p, q))))) out.push(c);
  return out;
}

interface Unit { line: number[]; text: number[]; shape: number[]; name: boolean[]; said: number[] }
/** true: birebir, false: benzer, null: kopya değil. */
function judge(A: Unit, B: Unit, i: number, j: number, n: number): boolean | null {
  if (n < MIN_TOKENS || Math.min(A.line[i + n - 1]! - A.line[i]!, B.line[j + n - 1]! - B.line[j]!) + 1 < MIN_LINES) return null;
  const pair = new Map<number, number>(), kinds = new Set<number>(), used = new Set<number>();
  let all = 0, same = 0, steady = 0, literals = 0, told = 0;
  for (let k = 0; k < n; k++) {
    kinds.add(A.shape[i + k]!);
    if (!A.name[i + k]) {
      if (A.said[i + k]) (literals++, (told += Number(A.said[i + k] === B.said[j + k])));
      continue;
    }
    const x = A.text[i + k]!, y = B.text[j + k]!;
    all++;
    used.add(x);
    if (x === y) same++;
    const want = pair.get(x);
    if (want === undefined) (pair.set(x, y), steady++);
    else if (want === y) steady++;
  }
  // Veri listeleri ve tekdüze satırlar: az çeşit sözcük, az ad.
  if (kinds.size < 9 || used.size < 6 || all < n * 0.15 || literals > n * 0.2) return null;
  if (same === all && told === literals) return true;
  // Adları değişmiş kopyada adların bir bölümü (çağrılan işlevler, alanlar) aynı kalır ve değişim tutarlıdır.
  return steady >= all * 0.92 && same >= all * 0.4 ? false : null;
}
