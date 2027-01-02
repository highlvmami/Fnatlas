import { Graph } from '@fnatlas/core/graph';
import { fileOf, type Edge, type FileResult, type Fix } from '@fnatlas/core/model';
import type { Notebook } from '../api.ts';
import type { Lang } from './i18n.ts';

/** Paylaşılan HTML dosyasının içine konan veri. Kaynak kod ve notlar yalnızca istenirse girer. */
export interface Shared {
  title: string;
  lang: Lang;
  date: string;
  files: FileResult[];
  hidden: Fix[];
  moves: Notebook['moves'];
  book?: Pick<Notebook, 'notes' | 'tours'>;
  sources?: Record<string, string>;
}

/** Haritayı çizmeye yetecek kadarını alır: özetler, istek adresleri, SQL ve tam yollar dışarıda kalır. */
export function pack(graph: Graph, fixes: readonly Fix[], o: Omit<Shared, 'files' | 'hidden'>): Shared {
  const edges = new Map<string, Edge[]>();
  for (const e of graph.allEdges()) {
    if (e.kind === 'dispatch') continue; // açılırken yeniden bulunur
    const f = fileOf(e.from), { calls: _, ...rest } = e;
    edges.set(f, [...(edges.get(f) ?? []), rest]);
  }
  return {
    ...o,
    hidden: fixes.filter((f) => f.do === 'hide').map(({ from, to }) => ({ from, to, do: 'hide' })),
    files: [...graph.results.values()].map((r) => ({
      file: { ...r.file }, edges: edges.get(r.file.path) ?? [], bodyHash: '', props: [],
      symbols: r.symbols.map(({ id, file, name, kind, line, endLine, parent }) => ({ id, file, name, kind, line, endLine, parent, hash: '' })),
    })),
  };
}
export function unpack(s: Shared): Graph {
  const g = new Graph();
  for (const r of s.files) g.set(r);
  g.fix(s.hidden);
  return g;
}

/** Tek dosya: dışarıdan hiçbir şey yüklemez, hiçbir yere bağlanmaz. */
export async function page(s: Shared, viewer: { js: string; css: string }): Promise<string> {
  const hash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(viewer.js)))));
  const text = s.title.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return ['<!doctype html>', `<html lang="${s.lang}">`, '<head>', '<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="referrer" content="no-referrer">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">`,
    `<title>${text} · Fnatlas</title>`, '<style>' + viewer.css + '</style>', '</head>', '<body class="page">',
    '<header id="top"></header><main id="main"><section id="stage"><canvas id="map" aria-hidden="true"></canvas><canvas id="over" tabindex="0" role="application"></canvas><div id="tools"></div></section><aside id="panel" class="side" hidden></aside></main><footer id="status"></footer><div id="live" class="sr" aria-live="polite"></div>',
    // "<" kaçırılır; koddaki hiçbir metin etiket sayılmaz.
    '<script type="application/json" id="data">' + JSON.stringify(s).replace(/</g, '\\u003c') + '</script>',
    '<script>' + viewer.js + '</script>', '</body>', '</html>', ''].join('\n');
}
