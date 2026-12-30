import { fileOf, nameOf } from '@fnatlas/core/model';
import type { Last, MiniBridge } from '../api.ts';
import { $, h, icon } from './dom.ts';
import { clock, num, setLang, t } from './i18n.ts';

// Yalnızca son kaydın etkisi; seçim ve ayrıntı ana pencerededir.
const bridge = (window as unknown as { fnatlas: MiniBridge }).fnatlas;
const dark = matchMedia('(prefers-color-scheme: dark)');
const start = await bridge.invoke('miniInit');
let now = start.last;

function render(): void {
  const { impact, repo, settings } = now;
  setLang(settings.language !== 'system' ? settings.language : start.locale.toLowerCase().startsWith('tr') ? 'tr' : 'en');
  document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light';
  const items = (impact?.items ?? []).filter((i) => i.depth > 0 && (settings.possible || i.certain) && (!settings.depth || i.depth <= settings.depth));
  const broken = (impact?.broken ?? []).filter((b) => settings.possible || b.certain);
  $('bar').replaceChildren(h('b', {}, impact ? impact.files.map(nameOf).join(', ') : (repo ?? 'Fnatlas')), impact ? h('small', {}, clock(impact.time)) : '', h('button', { class: 'flat', title: t('panel.close'), 'aria-label': t('panel.close'), onclick: () => void bridge.invoke('miniClose') }, icon('close')));
  const row = (id: string, dot: string, small: string, certain: boolean): HTMLElement =>
    h('button', { class: 'row', title: id, onclick: () => void bridge.invoke('miniGo', id) }, h('b', {}, h('i', { class: 'dot ' + dot }), nameOf(id)), certain ? null : h('span', { class: 'tag maybe' }, t('legend.possible')), h('small', {}, small));
  $('list').replaceChildren(
    ...(!impact
      ? [h('p', { class: 'empty' }, t(repo ? 'mini.empty' : 'mini.noRepo'))]
      : [
          h('p', { class: 'empty', role: 'status' }, items.length ? t('impact.summary', { changed: impact.changed.length, n: items.length }) : t('impact.none')),
          ...broken.map((b) => row(b.id, 'bad', t(`broken.${b.reason}`, { target: nameOf(b.target), given: b.given ?? 0, min: b.params?.min ?? 0, max: b.params?.max ?? 0, what: b.what ?? '' }), b.certain)),
          ...items.slice(0, 40).map((i) => row(i.id, i.depth === 1 ? 'h2' : 'h3', fileOf(i.id), i.certain)),
          ...(items.length > 40 ? [h('p', { class: 'empty' }, t('impact.more', { n: num(items.length - 40) }))] : []),
        ]),
  );
}
bridge.on((e) => ((now = e), render()));
dark.addEventListener('change', render);
document.addEventListener('keydown', (e) => e.key === 'Escape' && void bridge.invoke('miniClose'));
render();
