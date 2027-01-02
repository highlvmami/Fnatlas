import type { Graph } from './graph.ts';
import { fileOf } from './model.ts';
import { isTest } from './reach.ts';

export interface Part {
  /** Klasör adresi, "/" ile biter; repo kökündeki dosyalar için boş. */
  id: string;
  name: string;
  /** İçindeki kod dosyaları. */
  files: number;
}
export interface PartLink {
  from: string;
  to: string;
  count: number;
  /** En az bir kesin bağlantı var. */
  certain: boolean;
}
export interface Diagram {
  title: string;
  parts: Part[];
  links: PartLink[];
  /** Okunaklı kalsın diye çizilmeyen zayıf bağlantılar. */
  hidden: number;
}
export interface DiagramOptions {
  title: string;
  /** En çok kaç kutu olsun. */
  parts?: number;
  links?: number;
  tests?: boolean;
}

/** Klasör düzeyinde mimari şeması: en kalabalık klasör, kutu sınırı dolana kadar alt klasörlerine açılır. */
export function diagram(graph: Graph, o: DiagramOptions): Diagram {
  const max = o.parts ?? 12, files = [...graph.results.values()].filter((r) => r.file.analyzed && (o.tests || !isTest(r.file.path))).map((r) => r.file.path).sort();
  const groups = new Map<string, string[]>([['', files]]), closed = new Set<string>();
  const open = (id: string): Map<string, string[]> => {
    const out = new Map<string, string[]>();
    for (const f of groups.get(id)!) {
      const cut = f.indexOf('/', id.length), key = cut < 0 ? id : f.slice(0, cut + 1);
      out.set(key, [...(out.get(key) ?? []), f]);
    }
    return out;
  };
  for (;;) {
    const next = [...groups].filter(([id]) => !closed.has(id)).sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b))[0];
    if (!next) break;
    const [id] = next, inner = open(id), only = inner.size === 1 && !inner.has(id);
    closed.add(id);
    if (inner.size === 1 && !only) continue;
    if (!only && id && groups.size - 1 + inner.size > max) continue;
    groups.delete(id);
    for (const [k, v] of inner) groups.set(k, v);
  }
  const of = new Map<string, string>(), links = new Map<string, PartLink>();
  for (const [id, list] of groups) for (const f of list) of.set(f, id);
  for (const e of graph.allEdges()) {
    const from = of.get(fileOf(e.from)), to = of.get(fileOf(e.to));
    if (from === undefined || to === undefined || from === to) continue;
    const key = `${from}\n${to}`, l = links.get(key) ?? { from, to, count: 0, certain: false };
    l.count++;
    l.certain ||= e.certain;
    links.set(key, l);
  }
  const all = [...links.values()].sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to)), cut = o.links ?? 24;
  return {
    title: o.title,
    parts: [...groups].map(([id, list]) => ({ id, name: id ? id.slice(0, -1) : o.title, files: list.length })).sort((a, b) => a.id.localeCompare(b.id)),
    links: all.slice(0, cut),
    hidden: Math.max(0, all.length - cut),
  };
}

/** Kullananlar üstte, kullanılanlar altta olacak biçimde satırlar. */
export function rows(d: Diagram, width = 4): Part[][] {
  // Bağlantısı olmayan kutular gizlenmez, en alta yazılır.
  const alone = d.parts.filter((p) => !d.links.some((l) => l.from === p.id || l.to === p.id)).map((p) => p.id);
  const left = new Set(d.parts.map((p) => p.id).filter((x) => !alone.includes(x))), order: string[] = [], tail: string[] = [];
  const sum = (id: string, out: boolean): number => d.links.reduce((n, l) => n + (left.has(l.from) && left.has(l.to) && (out ? l.from : l.to) === id ? l.count : 0), 0);
  // Döngülerde en az ok ters kalsın: önce yalnızca kullananlar, sona yalnızca kullanılanlar.
  while (left.size) {
    const ids = [...left], sink = ids.find((x) => !sum(x, true)), source = ids.find((x) => !sum(x, false));
    const pick = sink ?? source ?? ids.sort((a, b) => sum(b, true) - sum(b, false) - (sum(a, true) - sum(a, false)) || a.localeCompare(b))[0]!;
    if (sink !== undefined) tail.unshift(pick);
    else order.push(pick);
    left.delete(pick);
  }
  order.push(...tail);
  const at = new Map(order.map((x, i) => [x, i])), rank = new Map<string, number>();
  for (const id of order) rank.set(id, Math.max(0, ...d.links.filter((l) => l.to === id && at.get(l.from)! < at.get(id)!).map((l) => rank.get(l.from)! + 1)));
  const byRank: string[][] = [];
  for (const id of order) (byRank[rank.get(id)!] ??= []).push(id);
  const x = new Map<string, number>(), place = (r: string[]): void => r.forEach((id, i) => x.set(id, (i + 0.5) / r.length));
  byRank.forEach(place);
  for (let turn = 0; turn < 6; turn++)
    for (const r of turn % 2 ? [...byRank].reverse() : byRank) {
      const mid = new Map(r.map((id) => {
        const near = d.links.flatMap((l) => (l.from === id ? [x.get(l.to)!] : l.to === id ? [x.get(l.from)!] : []));
        return [id, near.length ? near.reduce((a, b) => a + b, 0) / near.length : x.get(id)!];
      }));
      place(r.sort((a, b) => mid.get(a)! - mid.get(b)! || a.localeCompare(b)));
    }
  const part = new Map(d.parts.map((p) => [p.id, p]));
  if (alone.length) byRank.push(alone);
  return byRank.flatMap((r) => {
    const n = Math.ceil(r.length / width), size = Math.ceil(r.length / n);
    return Array.from({ length: n }, (_, i) => r.slice(i * size, (i + 1) * size).map((id) => part.get(id)!));
  });
}

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** GitHub README'sinde doğrudan çizilen Mermaid metni. */
export function mermaid(d: Diagram, files: (n: number) => string): string {
  const id = new Map(d.parts.map((p, i) => [p.id, `p${i}`])), label = (s: string): string => s.replace(/["&<>#`\\[\]]/g, (c) => `#${c.charCodeAt(0)};`);
  return ['flowchart TD',
    ...rows(d).flat().map((p) => `  ${id.get(p.id)}["${label(p.name)}<br/>${label(files(p.files))}"]`),
    ...d.links.map((l) => `  ${id.get(l.from)} ${l.certain ? '-->' : '-.->'} ${id.get(l.to)}`)].join('\n') + '\n';
}

/** Açık ve koyu temaya kendiliğinden uyan, dışarıdan hiçbir şey yüklemeyen SVG. */
export function svg(d: Diagram, text: { files: (n: number) => string; hidden: (n: number) => string }): string {
  const W = 960, BW = 200, BH = 54, GAP = 74, TOP = 62, r = rows(d), at = new Map<string, [number, number]>();
  r.forEach((row, i) => row.forEach((p, k) => at.set(p.id, [(W / row.length) * (k + 0.5), TOP + i * (BH + GAP)])));
  const H = TOP + r.length * (BH + GAP) - GAP + (d.hidden ? 52 : 28), most = Math.max(1, ...d.links.map((l) => l.count));
  const short = (s: string): string => (s.length > 25 ? `…${s.slice(-24)}` : s), n = (v: number): string => String(Math.round(v * 10) / 10);
  const lines = d.links.map((l) => {
    const [ax, ay] = at.get(l.from)!, [bx, by] = at.get(l.to)!, w = 1.2 + 2.6 * Math.sqrt(l.count / most);
    const shift = Math.max(-70, Math.min(70, (bx - ax) * 0.18)), sx = ax + shift, ex = bx - shift;
    let path: string;
    if (ay === by) {
      const dir = Math.sign(bx - ax), y = ay + BH;
      path = `M${n(ax + dir * 30)} ${n(y)}C${n(ax + dir * 50)} ${n(y + 42)} ${n(bx - dir * 50)} ${n(y + 42)} ${n(bx - dir * 30)} ${n(y + 7)}`;
    } else {
      const down = by > ay, y1 = down ? ay + BH : ay, y2 = down ? by - 7 : by + BH + 7;
      let x = sx, y = y1;
      const to = (tx: number, ty: number): string => {
        const k = (ty - y) * 0.5, c = `C${n(x)} ${n(y + k)} ${n(tx)} ${n(ty - k)} ${n(tx)} ${n(ty)}`;
        return (x = tx), (y = ty), c;
      };
      path = `M${n(sx)} ${n(y1)}`;
      // Aradaki satırlarda kutuların arkasından değil, arasından geçer.
      for (const row of down ? r : [...r].reverse()) {
        const top = at.get(row[0]!.id)![1];
        if (down ? top <= ay || top >= by : top >= ay || top <= by) continue;
        const want = x + ((ex - x) * (top + BH / 2 - y)) / (y2 - y), mids = row.map((p) => at.get(p.id)![0]), clear = BW / 2 + 12;
        const free = [want, ...mids.flatMap((m) => [m - clear, m + clear])].filter((v) => v > 6 && v < W - 6 && mids.every((m) => Math.abs(m - v) >= clear)).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0] ?? want;
        path += to(free, down ? top - 4 : top + BH + 4) + `L${n(free)} ${n((y = down ? top + BH + 4 : top - 4))}`;
      }
      path += to(ex, y2);
    }
    return `<path class="l" d="${path}" stroke-width="${n(w)}"${l.certain ? '' : ' stroke-dasharray="6 5"'} marker-end="url(#a)"><title>${esc(`${short(l.from || d.title)} → ${short(l.to || d.title)}: ${l.count}`)}</title></path>`;
  });
  const boxes = d.parts.map((p) => {
    const [x, y] = at.get(p.id)!;
    return `<g><title>${esc(p.name)}</title><rect class="b" x="${n(x - BW / 2)}" y="${n(y)}" width="${BW}" height="${BH}" rx="8"/><text class="n" x="${n(x)}" y="${n(y + 23)}">${esc(short(p.name))}</text><text class="s" x="${n(x)}" y="${n(y + 41)}">${esc(text.files(p.files))}</text></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${n(H)}" role="img" aria-label="${esc(d.title)}">
<style>.g{fill:#F5F3EC}.b{fill:#FDFCF9;stroke:#CFCBBE}.t,.n{fill:#1C2024}.s{fill:#5E636B}.l{fill:none;stroke:#7E848C}.m{fill:#7E848C}text{text-anchor:middle;font-family:"Segoe UI",system-ui,sans-serif}.t{font-size:17px;font-weight:600}.n{font-size:13px;font-weight:600;font-family:Consolas,"SF Mono",Menlo,monospace}.s{font-size:11.5px}
@media (prefers-color-scheme:dark){.g{fill:#16191D}.b{fill:#20242A;stroke:#3A4048}.t,.n{fill:#ECEAE3}.s{fill:#A3A8AF}.l{stroke:#7B828B}.m{fill:#7B828B}}</style>
<defs><marker id="a" viewBox="0 0 8 8" refX="1.5" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path class="m" d="M0 0L8 4L0 8Z"/></marker></defs>
<rect class="g" width="${W}" height="${n(H)}" rx="14"/>
<text class="t" x="${W / 2}" y="34">${esc(d.title)}</text>
${lines.join('\n')}
${boxes.join('\n')}
${d.hidden ? `<text class="s" x="${W / 2}" y="${n(H - 18)}">${esc(text.hidden(d.hidden))}</text>\n` : ''}</svg>
`;
}
