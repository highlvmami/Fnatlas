import { diagram, mermaid, svg } from '@fnatlas/core/diagram';
import type { Graph } from '@fnatlas/core/graph';
import type { Fix } from '@fnatlas/core/model';
import type { Bridge, Notebook } from '../api.ts';
import { h, icon } from './dom.ts';
import { num, t, type Lang } from './i18n.ts';
import type { MapView } from './map.ts';
import { pack, page } from './pack.ts';

export interface ShareDeps {
  bridge: Bridge;
  graph: Graph;
  map: MapView;
  fixes: readonly Fix[];
  book: Notebook;
  title: string;
  version: string;
  lang: Lang;
  source: (file: string) => Promise<string | null>;
  say: (text: string) => void;
}

/** PR özetini açan iş akışı. Repoya kullanıcı kendisi ekler. */
export const workflow = (version: string, lang: Lang): string => `name: Fnatlas
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  impact:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 2
          persist-credentials: false
      - uses: highlvmami/Fnatlas@v${version}
        with:
          lang: ${lang}
`;

/** Paylaşılacak tek dosya. */
export async function sharedPage(d: ShareDeps, o: { code: boolean; notes: boolean }): Promise<string> {
  const sources: Record<string, string> = {};
  if (o.code)
    await Promise.all([...d.graph.results.keys()].map(async (f) => {
      const text = await d.source(f);
      if (text !== null) sources[f] = text;
    }));
  const viewer = await d.bridge.invoke('viewer');
  return page(pack(d.graph, d.fixes, {
    title: d.title, lang: d.lang, date: new Date().toLocaleDateString(d.lang), moves: d.book.moves,
    ...(o.notes ? { book: { notes: d.book.notes, tours: d.book.tours } } : {}), ...(o.code ? { sources } : {}),
  }), viewer);
}

export function openShare(d: ShareDeps): void {
  const box = h('dialog', { id: 'share', 'aria-label': t('share.title') }), state = h('p', { class: 'state', role: 'status' });
  const hasNotes = Object.keys(d.book.notes).length + d.book.tours.length > 0, name = d.title.replace(/[<>:"/\\|?*]/g, '-');
  /** Kaydeder ve sonucu aynı pencerede söyler. */
  const save = async (button: HTMLButtonElement, file: string, make: () => Promise<string | Uint8Array>): Promise<void> => {
    button.disabled = true;
    state.textContent = t('share.working');
    try {
      const saved = await d.bridge.invoke('saveFile', file, await make());
      state.textContent = saved ? t('share.saved', { file: saved }) : '';
    } catch {
      state.textContent = t('share.failed');
    }
    button.disabled = false;
  };
  const button = (label: string, run: (b: HTMLButtonElement) => void, cls = 'btn'): HTMLButtonElement => {
    const b: HTMLButtonElement = h('button', { class: cls, onclick: () => run(b) }, label);
    return b;
  };
  const choice = (value: string, label: string, checked: boolean): HTMLElement => h('label', {}, h('input', { type: 'radio', name: 'code', value, checked }), label);
  const warn = h('p', { class: 'note', hidden: true }, t('share.codeWarn')), code = h('fieldset', { onchange: () => (warn.hidden = !withCode()) }, h('legend', {}, t('share.code')), choice('no', t('share.codeNo'), true), choice('yes', t('share.codeYes'), false));
  const withCode = (): boolean => code.querySelector<HTMLInputElement>('input[value="yes"]')!.checked;
  const notes = h('input', { type: 'checkbox' });

  const tests = h('input', { type: 'checkbox', onchange: () => draw() }), preview = h('img', { alt: t('share.schemeAlt') });
  const files = (n: number): string => t('share.files', { n: num(n) });
  const scheme = (): ReturnType<typeof diagram> => diagram(d.graph, { title: d.title, tests: tests.checked });
  const picture = (): string => svg(scheme(), { files, hidden: (n) => t('share.hidden', { n: num(n) }) });
  const draw = (): void => void (preview.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(picture()));
  draw();
  const image = (whole: boolean) => async (): Promise<Uint8Array> => new Uint8Array(await (await d.map.picture(whole)).arrayBuffer());
  box.append(
    h('header', {}, h('h2', {}, t('share.title')), h('span'), h('button', { class: 'flat', title: t('panel.close'), 'aria-label': t('panel.close'), onclick: () => box.close() }, icon('close'))),
    h('div', { class: 'scroll' },
      h('section', {}, h('h3', {}, t('share.html')), h('p', {}, t('share.htmlHelp')), code, warn, hasNotes && h('label', { class: 'check' }, notes, t('share.notes')),
        button(t('share.saveHtml'), (b) => void save(b, `${name}-harita.html`, () => sharedPage(d, { code: withCode(), notes: notes.checked })), 'btn main')),
      h('section', {}, h('h3', {}, t('share.image')), h('p', {}, t('share.imageHelp')), h('div', { class: 'acts' },
        button(t('share.view'), (b) => void save(b, `${name}-harita.png`, image(false))), button(t('share.whole'), (b) => void save(b, `${name}-harita.png`, image(true))))),
      h('section', {}, h('h3', {}, t('share.scheme')), h('p', {}, t('share.schemeHelp')), preview, h('label', { class: 'check' }, tests, t('share.tests')), h('div', { class: 'acts' },
        button(t('share.copy'), () => void d.bridge.invoke('copy', '```mermaid\n' + mermaid(scheme(), files) + '```\n').then(() => (state.textContent = t('share.copied')))),
        button(t('share.saveSvg'), (b) => void save(b, `${name}-sema.svg`, async () => picture())))),
      h('section', {}, h('h3', {}, t('share.pr')), h('p', {}, t('share.prHelp')), h('div', { class: 'acts' },
        button(t('share.prCopy'), () => void d.bridge.invoke('copy', workflow(d.version, d.lang)).then(() => (state.textContent = t('share.prCopied')))))),
    ),
    state,
  );
  box.addEventListener('close', () => box.remove());
  box.addEventListener('pointerdown', (e) => e.target === box && box.close());
  document.body.append(box);
  box.showModal();
}
