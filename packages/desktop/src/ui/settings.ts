import { CHOICES, type Bridge, type Settings } from '../api.ts';
import { $, h, icon } from './dom.ts';
import { fold } from './fold.ts';
import { t, type Key } from './i18n.ts';

export const EDITORS: Record<Settings['editor'], string> = { vscode: 'VS Code', 'vscode-insiders': 'VS Code Insiders', vscodium: 'VSCodium', cursor: 'Cursor', windsurf: 'Windsurf' };
const KEYS: [keys: string, what: Key][] = [
  ['Ctrl K', 'keys.search'], ['Ctrl O', 'keys.open'], ['Ctrl ,', 'keys.settings'], ['key.tabs', 'keys.tabs'], ['F6', 'keys.region'], ['key.alt', 'keys.back'],
  ['key.arrows', 'keys.move'], ['key.enter', 'keys.inout'], ['key.shift', 'keys.pan'], ['key.zoom', 'keys.zoom'], ['0', 'keys.fit'], ['key.pages', 'keys.tour'], ['Esc', 'keys.escape'], ['Ctrl M', 'keys.mini'], ['Ctrl V', 'keys.paste'], ['F1', 'keys.help'],
];

export function openSettings(bridge: Bridge, now: () => Settings, version: string, updateText: () => string, query = ''): void {
  const d = $<HTMLDialogElement>('settings');
  const save = (patch: Partial<Settings>): void => void bridge.invoke('saveSettings', { ...now(), ...patch });
  const s = now();
  type Item = { el: HTMLElement; words: string };
  const groups: { title: string; items: Item[] }[] = [];
  const group = (key: Key): void => void groups.push({ title: t(key), items: [] });
  const add = (label: string, help: string, el: HTMLElement, more = ''): void => void groups.at(-1)!.items.push({ el, words: fold([groups.at(-1)!.title, label, help, more].join(' ')) });
  const pick = <K extends keyof typeof CHOICES>(key: K, name: (v: Settings[K]) => string, help = ''): void => {
    const label = t(`settings.${key}` as Key), values = CHOICES[key] as readonly unknown[] as readonly Settings[K][];
    const select = h('select', { 'data-key': key, onchange: () => save({ [key]: values[select.selectedIndex] }) }, values.map((v) => h('option', { value: String(v), selected: s[key] === v }, name(v))));
    add(label, help, h('label', { class: 'set' }, h('span', {}, label), select, help && h('small', {}, help)), values.map(name).join(' '));
  };
  const check = (key: 'possible' | 'reopen' | 'checkUpdates', label: Key, help = ''): void =>
    add(t(label), help, h('label', { class: 'set' }, h('span', {}, t(label)), h('input', { type: 'checkbox', 'data-key': key, checked: s[key], onchange: (e: Event) => save({ [key]: (e.target as HTMLInputElement).checked }) }), help && h('small', {}, help)));
  const named = (key: string) => (v: unknown): string => t(`settings.${key}.${v}` as Key);

  group('settings.group.look');
  pick('language', named('language'));
  pick('theme', named('theme'));
  pick('scale', (v) => t('percent', { n: v }));
  pick('motion', named('motion'), t('settings.motion.help'));

  group('settings.group.map');
  pick('layer', (v) => t(`layer.${v}`));
  check('possible', 'settings.possible', t('settings.possible.help'));
  pick('depth', named('depth'));

  group('settings.group.scan');
  const area = h('textarea', { value: s.exclude.join('\n'), spellcheck: false, 'aria-label': t('settings.exclude') });
  add(t('settings.exclude'), t('settings.exclude.help'), h('div', { class: 'set' }, h('span', {}, t('settings.exclude')), h('button', { class: 'btn', onclick: () => save({ exclude: area.value.split('\n').map((x) => x.trim()).filter(Boolean) }) }, t('settings.save')), h('small', {}, t('settings.exclude.help')), area));

  group('settings.group.tools');
  pick('editor', (v) => EDITORS[v]);
  const termButton = h('button', { class: 'btn' }), termText = h('small', {}, t('settings.terminal.help'));
  const terminal = async (install?: boolean): Promise<void> => {
    const on = await (install === undefined ? bridge.invoke('terminal') : bridge.invoke('terminal', install));
    termButton.textContent = t(on ? 'settings.terminal.remove' : 'settings.terminal.add');
    termButton.onclick = () => void terminal(!on);
    if (install !== undefined) termText.textContent = t(on ? 'settings.terminal.done' : install ? 'settings.terminal.dev' : 'settings.terminal.help');
  };
  void terminal();
  add(t('settings.terminal'), t('settings.terminal.help'), h('div', { class: 'set' }, h('span', {}, t('settings.terminal')), termButton, termText), 'cli cmd powershell');
  const extText = h('small', {}, t('settings.extension.help'));
  const extButton: HTMLButtonElement = h('button', { class: 'btn', onclick: async () => {
    extButton.disabled = true;
    extText.textContent = t('settings.extension.wait');
    const ok = await bridge.invoke('installExtension');
    extButton.disabled = false;
    extText.textContent = t(ok ? 'settings.extension.done' : 'settings.extension.fail', { editor: EDITORS[now().editor] });
  } }, t('settings.extension.add'));
  add(t('settings.extension'), t('settings.extension.help'), h('div', { class: 'set' }, h('span', {}, t('settings.extension')), extButton, extText), 'codelens');

  group('settings.group.app');
  check('reopen', 'settings.reopen');
  check('checkUpdates', 'settings.updates', t('settings.updates.help'));
  add(t('settings.version', { v: version }), t('settings.updates.now'), h('div', { class: 'set' }, h('span', {}, t('settings.version', { v: version })), h('button', { class: 'btn', onclick: () => void bridge.invoke('checkUpdate') }, t('settings.updates.now')), h('small', { id: 'updateText' }, updateText()), h('button', { class: 'text', onclick: () => void bridge.invoke('openReleases') }, t('update.releases'))));

  group('settings.group.keys');
  for (const [keys, what] of KEYS) {
    const name = keys.startsWith('key.') ? t(keys as Key) : keys;
    add(t(what), name, h('div', { class: 'set keys' }, h('span', {}, t(what)), h('kbd', {}, name)));
  }

  const none = h('p', { class: 'note', hidden: true });
  const sections = groups.map((g) => ({ ...g, el: h('section', {}, h('h3', {}, g.title), g.items.map((i) => i.el)) }));
  const filter = (): void => {
    const words = fold(box.value).split(/\s+/).filter(Boolean);
    let any = false;
    for (const g of sections) {
      let some = false;
      for (const i of g.items) {
        i.el.hidden = !words.every((w) => i.words.includes(w));
        some ||= !i.el.hidden;
      }
      g.el.hidden = !some;
      any ||= some;
    }
    none.hidden = any;
    none.textContent = any ? '' : t('settings.none', { q: box.value.trim() });
  };
  const box = h('input', { type: 'text', placeholder: t('settings.search'), 'aria-label': t('settings.search'), spellcheck: false, value: query, oninput: filter });
  d.setAttribute('aria-label', t('settings.title'));
  d.replaceChildren(
    h('header', {}, h('h2', {}, t('settings.title')), h('div', { class: 'find' }, icon('search'), box), h('button', { class: 'flat', title: t('panel.close'), 'aria-label': t('panel.close'), onclick: () => d.close() }, icon('close'))),
    h('div', { class: 'scroll' }, sections.map((g) => g.el), none),
  );
  filter();
  if (!d.open) d.showModal();
  box.focus();
}
