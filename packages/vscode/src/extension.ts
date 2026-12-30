import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import { Client, locate, type Lens } from './client.ts';

const tr = vscode.env.language.startsWith('tr');
const T = tr
  ? { lens: (n: number, p: number) => (n ? `${n} yeri etkiler${p ? ` (${p} olası)` : ''}` : 'etkilediği yer bulunamadı'), map: 'Haritada göster', title: (n: string) => `${n} değişirse etkilenen yerler`, certain: 'kesin', possible: 'olası', steps: (n: number) => (n === 1 ? 'doğrudan' : `${n} adım`), missing: 'Fnatlas programı bulunamadı. Kurup bir kez açtıktan sonra yeniden dene.', get: 'İndirme sayfası', ended: 'Fnatlas çözümleyicisi kapandı.', again: 'Yeniden başlat' }
  : { lens: (n: number, p: number) => (n ? `affects ${n} place${n === 1 ? '' : 's'}${p ? ` (${p} possible)` : ''}` : 'affects nothing found'), map: 'Show on map', title: (n: string) => `Affected if ${n} changes`, certain: 'certain', possible: 'possible', steps: (n: number) => (n === 1 ? 'direct' : `${n} steps`), missing: "The Fnatlas program wasn't found. Install it, open it once, then try again.", get: 'Download page', ended: 'The Fnatlas analyzer closed.', again: 'Restart' };
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|cs)$/i;

/** Ayardaki yol, yoksa programın ilk açılışta yazdığı kayıt. */
function program(): string | null {
  const own = vscode.workspace.getConfiguration('fnatlas').get<string>('program');
  if (own) return existsSync(own) ? own : null;
  try {
    const { exe } = JSON.parse(readFileSync(path.join(process.env.APPDATA ?? '', 'Fnatlas', 'program.json'), 'utf8')) as { exe: string };
    return existsSync(exe) ? exe : null;
  } catch {
    return null;
  }
}
const slash = (f: string): string => f.replace(/\\/g, '/');

export function activate(context: vscode.ExtensionContext): void {
  const clients = new Map<string, Client | null>();
  const known = new Map<string, { lenses: Lens[]; lines: string[] }>();
  const refresh = new vscode.EventEmitter<void>();
  let told = false;

  async function missing(): Promise<void> {
    if (told) return;
    told = true;
    if ((await vscode.window.showInformationMessage(T.missing, T.get)) === T.get) void vscode.env.openExternal(vscode.Uri.parse('https://github.com/highlvmami/Fnatlas/releases'));
  }
  function clientOf(uri: vscode.Uri): Client | null {
    const folder = uri.scheme === 'file' ? vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath : undefined;
    if (!folder) return null;
    if (clients.has(folder)) return clients.get(folder)!;
    const exe = program();
    if (!exe) return void missing(), null;
    const c = new Client(exe, [], folder, () => (known.clear(), refresh.fire()), () => {
      if (clients.get(folder) !== c) return;
      clients.set(folder, null); // döngüye girmemek için kendiliğinden yeniden açılmaz
      void vscode.window.showWarningMessage(T.ended, T.again).then((x) => x && restart());
    });
    clients.set(folder, c);
    return c;
  }
  function restart(): void {
    const old = [...clients.values()];
    clients.clear();
    known.clear();
    told = false;
    for (const c of old) c?.close();
    refresh.fire();
  }
  const inside = (c: Client, uri: vscode.Uri): string => slash(path.relative(c.root, uri.fsPath));

  const lenses: vscode.CodeLensProvider = {
    onDidChangeCodeLenses: refresh.event,
    async provideCodeLenses(doc) {
      const cfg = vscode.workspace.getConfiguration('fnatlas', doc.uri);
      if (!cfg.get('lens')) return [];
      const c = clientOf(doc.uri), key = doc.uri.toString();
      if (!c) return [];
      const now = doc.getText().split(/\r?\n/);
      try {
        await c.ready;
        let k = known.get(key);
        if (!k) {
          const list = await c.lens(inside(c, doc.uri));
          const lines = doc.isDirty ? readFileSync(doc.uri.fsPath, 'utf8').split(/\r?\n/) : now;
          known.set(key, (k = { lenses: list, lines }));
        }
        const { lenses: list, lines } = k, least = cfg.get<number>('lensMinimum') ?? 1;
        return list.filter((l) => l.affected >= least).flatMap((l) => {
          const line = locate(lines, now, l.line);
          return line === null ? [] : [new vscode.CodeLens(new vscode.Range(line - 1, 0, line - 1, 0), { title: T.lens(l.affected, l.possible), command: 'fnatlas.list', arguments: [doc.uri, l] })];
        });
      } catch {
        return [];
      }
    },
  };

  async function list(uri: vscode.Uri, l: Lens): Promise<void> {
    const c = clientOf(uri);
    if (!c) return;
    const places = await c.impact(l.id);
    const items = places.map((p) => ({ label: p.id.includes('#') ? p.id.slice(p.id.indexOf('#') + 1) : path.posix.basename(p.file), description: `${T.steps(p.depth)}${p.certain ? '' : `, ${T.possible}`}`, detail: `${p.file}:${p.line}`, place: p }));
    const map = { label: `$(map) ${T.map}`, alwaysShow: true, place: null };
    const got = await vscode.window.showQuickPick([map, ...items], { title: T.title(l.name), matchOnDetail: true });
    if (!got) return;
    if (!got.place) return onMap(c, l.id);
    const at = new vscode.Position(got.place.line - 1, 0);
    await vscode.window.showTextDocument(vscode.Uri.file(path.join(c.root, got.place.file)), { selection: new vscode.Range(at, at) });
  }
  function onMap(c: Client, place: string): void {
    const exe = program();
    if (exe) spawn(exe, [c.root, `--goto=${place}`], { detached: true, stdio: 'ignore' }).unref();
  }

  // Kayıtlar toplanıp birlikte gönderilir; branch değişiminde yüzlerce dosya birden gelir.
  const pending = new Map<Client, Set<string>>();
  let timer: NodeJS.Timeout | undefined;
  const touched = (uri: vscode.Uri): void => {
    const folder = vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath, c = folder ? clients.get(folder) : null;
    if (!c?.root || /[\\/](?:node_modules|\.git)[\\/]/.test(uri.fsPath)) return;
    pending.set(c, (pending.get(c) ?? new Set()).add(inside(c, uri)));
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const work = [...pending];
      pending.clear();
      const changed = await Promise.all(work.map(([x, files]) => x.saved([...files]).then((r) => r.changed, () => false)));
      if (changed.some(Boolean)) (known.clear(), refresh.fire());
    }, 120);
  };
  const watcher = vscode.workspace.createFileSystemWatcher('**/*');

  context.subscriptions.push(
    refresh, watcher,
    watcher.onDidChange(touched), watcher.onDidCreate(touched), watcher.onDidDelete(touched),
    vscode.languages.registerCodeLensProvider(['javascript', 'javascriptreact', 'typescript', 'typescriptreact', 'vue', 'svelte', 'python', 'go', 'csharp'].map((language) => ({ language, scheme: 'file' })), lenses),
    vscode.commands.registerCommand('fnatlas.list', list),
    vscode.commands.registerCommand('fnatlas.restart', restart),
    vscode.commands.registerCommand('fnatlas.showOnMap', async () => {
      const e = vscode.window.activeTextEditor;
      if (!e || !CODE.test(e.document.uri.fsPath)) return;
      const c = clientOf(e.document.uri);
      if (!c) return;
      await c.ready.catch(() => {});
      if (c.root) onMap(c, `${inside(c, e.document.uri)}:${e.selection.active.line + 1}`);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('fnatlas.program')) restart();
      else if (e.affectsConfiguration('fnatlas')) refresh.fire();
    }),
    { dispose: () => { const all = [...clients.values()]; clients.clear(); for (const c of all) c?.close(); } },
  );
}
