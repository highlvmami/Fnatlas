/** Dosya başına ölçülen satırlar: [satır, kaç kez çalıştı]. */
export type Coverage = Record<string, [number, number][]>;

/** Hazır bir lcov raporunu okur. locate, rapordaki yolu repodaki dosyaya çevirir. */
export function parseLcov(text: string, locate: (path: string) => string | null): Coverage {
  const out: Coverage = {};
  let rows: [number, number][] | null = null;
  for (const l of text.split(/\r?\n/)) {
    if (l.startsWith('SF:')) {
      const f = locate(l.slice(3).trim());
      rows = f ? (out[f] ??= []) : null;
    } else if (l === 'end_of_record') rows = null;
    else if (rows && l.startsWith('DA:')) {
      const [line, hits] = l.slice(3).split(',').map(Number);
      if (Number.isFinite(line) && Number.isFinite(hits)) rows.push([line!, hits!]);
    }
  }
  return out;
}
/** Satır aralığının çalışan oranı; raporda satırı yoksa null. */
export function covered(rows: [number, number][] | undefined, from = 1, to = Infinity): number | null {
  const own = rows?.filter(([l]) => l >= from && l <= to) ?? [];
  return own.length ? own.filter(([, n]) => n > 0).length / own.length : null;
}
