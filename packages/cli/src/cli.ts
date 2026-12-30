import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';
import { createCompiler7, cycles, Engine, fileOf, git, nameOf, risk, Store, testRuns, unused, type Risk } from '@fnatlas/core';
import { serve } from './serve.ts';
import { TEXT, type Lang } from './text.ts';

export interface Host {
  version: string;
  cwd: string;
  lang: Lang;
  out: (s: string) => void;
  err: (s: string) => void;
  color: boolean;
  /** Derleyicinin yeri; boşsa node_modules'tan bulunur. */
  compiler?: string;
  exclude?: string[];
  /** Masaüstüyle paylaşılan önbellek. */
  db?: (root: string) => string;
  open?: (dir: string) => void;
}
class Stop extends Error {}

const VALUES = new Set(['--base', '--fail-on', '--lang', '-C']);
const FLAGS = new Set(['--staged', '--json', '--all', '--run', '--help', '-h', '--version']);

/** Terminal komutu. Çıkış kodu: 0 tamam, 1 risk eşiği aşıldı ya da test geçmedi, 2 hata. */
export async function run(argv: string[], host: Host): Promise<number> {
  const opt = new Map<string, string>(), args: string[] = [];
  let T = TEXT[host.lang];
  try {
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i]!, eq = a.startsWith('--') ? a.indexOf('=') : -1, key = eq > 0 ? a.slice(0, eq) : a;
      if (VALUES.has(key)) {
        const v = eq > 0 ? a.slice(eq + 1) : argv[++i];
        if (!v) throw new Stop(T.need(key));
        opt.set(key, v);
      } else if (FLAGS.has(a)) opt.set(a, '');
      else if (a.startsWith('-')) throw new Stop(T.badOption(a));
      else args.push(a);
    }
    const lang = opt.get('--lang');
    if (lang !== undefined) {
      if (lang !== 'tr' && lang !== 'en') throw new Stop(T.badOption(`--lang ${lang}`));
      T = TEXT[lang];
    }
    const [command, ...rest] = args;
    if (opt.has('--version')) return host.out(host.version), 0;
    if (!command || command === 'help' || opt.has('--help') || opt.has('-h')) return host.out(T.help), 0;
    const cwd = path.resolve(host.cwd, opt.get('-C') ?? '.');
    if (!statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw new Stop(T.noPlace(cwd));
    if (command === 'open') return host.open?.(path.resolve(cwd, rest[0] ?? '.')), 0;
    if (!['risk', 'impact', 'path', 'unused', 'cycles', 'api', 'table', 'alerts', 'tests', 'serve'].includes(command)) throw new Stop(T.unknown(command));
    const fail = opt.get('--fail-on');
    if (fail !== undefined && fail !== 'medium' && fail !== 'high') throw new Stop(T.badOption(`--fail-on ${fail}`));

    const root = await git(cwd, ['rev-parse', '--show-toplevel']).then((s) => path.resolve(s.trim()), () => (command === 'risk' || command === 'tests' ? Promise.reject(new Stop(T.git)) : cwd));
    const store = host.db ? new Store(host.db(root)) : undefined;
    let told = false;
    const engine = await Engine.open(root, {
      createCompiler: (r, g) => createCompiler7(r, g, host.compiler),
      ...(store ? { store } : {}),
      exclude: host.exclude ?? [],
      ephemeral: command === 'serve',
      onProgress: (p) => {
        if (p.stage === 'outline' && !told && !opt.has('--json')) (told = true), host.err(T.scanning);
      },
    });
    try {
      if (command === 'serve') return await serve(engine, rest[0] ?? ''); // VS Code eklentisi için; yardımda yazmaz
      return await commands(command, rest, opt, engine, cwd, host, T);
    } finally {
      engine.close();
    }
  } catch (e) {
    host.err(e instanceof Stop ? e.message : `fnatlas: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
    return 2;
  }
}

async function commands(command: string, args: string[], opt: Map<string, string>, engine: Engine, cwd: string, host: Host, T: (typeof TEXT)[Lang]): Promise<number> {
  const { graph, root } = engine;
  const json = opt.has('--json'), max = opt.has('--all') ? Infinity : 12;
  const paint = (code: number, s: string): string => (host.color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const dim = (s: string): string => paint(90, s);
  const at = (id: string): string => { const s = graph.symbols.get(id); return s ? `${s.file}:${s.line}` : fileOf(id); };
  const label = (id: string): string => (id.includes('#') ? `${nameOf(id)}  ${dim(at(id))}` : id);
  const maybe = (certain: boolean): string => (certain ? '' : `  ${paint(33, `(${T.maybe})`)}`);
  const list = (head: string, rows: string[]): void => {
    if (!rows.length) return;
    host.out(`\n${paint(1, head)} (${rows.length})`);
    for (const r of rows.slice(0, max)) host.out(`  ${r}`);
    if (rows.length > max) host.out(`  ${dim(T.more(rows.length - max))}`);
  };
  const print = (v: unknown): number => (host.out(JSON.stringify(v, null, 2)), 0);

  const place = (arg: string | undefined, name: string): string => {
    if (!arg) throw new Stop(T.need(name));
    const rel = (f: string): string => path.relative(root, path.resolve(cwd, f)).replace(/\\/g, '/');
    if (graph.has(arg)) return arg;
    const [f, n] = arg.split('#');
    if (n && graph.has(`${rel(f!)}#${n}`)) return `${rel(f!)}#${n}`;
    if (graph.results.has(rel(arg))) return rel(arg);
    const m = /^(.*):(\d+)$/.exec(arg);
    const r = m && (graph.results.get(m[1]!) ?? graph.results.get(rel(m[1]!)));
    if (r) {
      const line = Number(m![2]);
      return r.symbols.filter((s) => s.line <= line && s.endLine >= line).sort((a, b) => a.endLine - a.line - (b.endLine - b.line))[0]?.id ?? r.file.path;
    }
    const found = [...graph.symbols.values()].filter((s) => s.name === arg);
    const loose = found.length ? found : graph.named(arg).map((id) => graph.symbols.get(id)!);
    if (loose.length === 1) return loose[0]!.id;
    throw new Stop(loose.length ? `${T.many(arg)}\n${loose.slice(0, 20).map((s) => `  ${s.id}`).join('\n')}` : T.noPlace(arg));
  };
  const affected = (items: Risk['items']): void => {
    const rows = items.filter((i) => i.depth > 0);
    list(`${T.affected}, ${T.direct}`, rows.filter((i) => i.depth === 1).map((i) => label(i.id) + maybe(i.certain)));
    list(`${T.affected}, ${T.indirect}`, rows.filter((i) => i.depth > 1).map((i) => label(i.id) + maybe(i.certain)));
  };

  if (command === 'impact') {
    const id = place(args[0], '<yer>'), items = graph.impact([id]);
    if (json) return print({ id, items });
    host.out(label(id));
    affected(items);
    if (items.length < 2) host.out(T.none);
    return 0;
  }
  if (command === 'path') {
    const a = place(args[0], '<yer> <yer>'), b = place(args[1], '<yer> <yer>');
    const steps = graph.path(a, b) ?? graph.path(b, a);
    if (json) return print(steps);
    if (!steps) return host.out(T.noPath), 1;
    steps.forEach((s, i) => host.out(`${i ? '  → ' : ''}${label(s.id)}${s.edge ? maybe(s.edge.certain) : ''}`));
    return 0;
  }
  if (command === 'unused') {
    const u = unused(root, graph, (f) => engine.source(f));
    if (json) return print(u);
    if (!u.length) return host.out(T.none), 0;
    host.out(T.unusedHead(u.length));
    for (const x of u.slice(0, max)) host.out(`  ${label(x.id)}  ${dim(`${T.unusedWhy[x.why]}, ${T.lines(x.lines)}`)}`);
    if (u.length > max) host.out(`  ${dim(T.more(u.length - max))}`);
    return 0;
  }
  if (command === 'cycles') {
    const c = cycles(graph);
    if (json) return print(c);
    if (!c.length) host.out(T.none);
    for (const x of c) host.out(`${paint(1, T.files(x.files.length))}: ${[...x.loop, x.loop[0]].join(' → ')}`);
    return 0;
  }

  if (command === 'api') {
    const { routes } = graph.flow().report(), want = args.join(' ').toLowerCase();
    const one = routes.find((x) => x.key.toLowerCase() === want), found = one ? [one] : routes.filter((x) => x.key.toLowerCase().includes(want));
    if (json) return print(found.map((x) => (found.length === 1 ? { ...x, steps: graph.flow().path(x.key) } : x)));
    if (found.length === 1) graph.flow().path(found[0]!.key).forEach((s, i) => host.out(`${i ? '  → ' : ''}${T.step[s.kind]}: ${s.text}${s.id ? `  ${dim(`${fileOf(s.id)}:${s.line}`)}` : ''}${maybe(s.certain)}`));
    else list(T.api, found.map((x) => `${x.key}  ${dim(`${x.file}:${x.line}`)}${maybe(x.certain)}`));
    if (!found.length) host.out(T.none);
    return 0;
  }
  if (command === 'table') {
    const { tables } = graph.flow().report(), [name, column] = (args[0] ?? '').split('.');
    if (!name) {
      if (json) return print(tables);
      if (!tables.length) host.out(T.none);
      return list(T.tables, tables.map((x) => `${x.name}  ${dim(x.columns.join(', '))}`)), 0;
    }
    const info = tables.find((x) => x.name.toLowerCase() === name.toLowerCase());
    const col = column && info?.columns.find((x) => x.toLowerCase() === column.toLowerCase());
    if (!info || (column && !col)) throw new Stop(T.noPlace(args[0]!));
    const uses = graph.flow().column(info.name, col || null), routes = graph.flow().routesTo(uses.filter((u) => u.mode !== 'define').map((u) => u.id));
    if (json) return print({ table: info.name, column: col || null, uses, routes: routes.map((x) => x.key) });
    for (const m of ['write', 'read', 'define'] as const) list(T.mode[m], uses.filter((u) => u.mode === m).map((u) => `${nameOf(u.id)}  ${dim(`${fileOf(u.id)}:${u.line}`)}${maybe(u.certain)}`));
    list(T.api, routes.map((x) => x.key));
    return 0;
  }
  if (command === 'alerts') {
    const { warnings } = graph.flow().report();
    if (json) return print(warnings);
    for (const k of ['unguarded', 'missing', 'loop', 'uncalled'] as const) list(T.alert[k], warnings.filter((w) => w.kind === k).map((w) => `${w.what}  ${dim(`${fileOf(w.id)}:${w.line}`)}${maybe(w.certain)}`));
    if (!warnings.length) host.out(T.none);
    return 0;
  }

  const r = await risk(engine, opt.get('--base') ?? 'HEAD', opt.has('--staged'));
  if (command === 'tests') {
    const { runs, unknown } = testRuns(root, r.tests.map((t) => t.file));
    if (json) return print({ tests: r.tests, runs, unknown });
    if (!r.tests.length) return host.out(T.none), 0;
    list(T.tests, r.tests.map((t) => t.file + maybe(t.certain)));
    if (unknown.length) host.out(`\n${T.noRunner}\n${unknown.map((f) => `  ${f}`).join('\n')}`);
    if (!opt.has('--run')) return 0;
    let code = unknown.length ? 1 : 0;
    for (const x of runs) {
      host.out(`\n${paint(1, T.running(x.runner, x.cwd, x.files.length))}`);
      code = (await execute(x.args, path.join(root, x.cwd), host)) || code;
    }
    return code ? 1 : 0;
  }
  const over = opt.get('--fail-on');
  const code = (over === 'high' && r.level === 'high') || (over === 'medium' && (r.level === 'high' || r.level === 'medium')) ? 1 : 0;
  if (json) return print(r), code;
  if (r.level === 'none') return host.out(T.noChange(r.files.length)), 0;
  host.out(`${paint(1, T.risk)}: ${paint(r.level === 'high' ? 31 : r.level === 'medium' ? 33 : 32, T.level[r.level])}`);
  for (const w of r.why) host.out(`  • ${T.why[w]}`);
  host.out(dim(T.versus(r.base, r.files.length, r.changed.length)));
  list(T.broken, r.broken.map((b) => `${paint(31, `${fileOf(b.id)}:${b.line}`)}  ${b.reason === 'route' ? `${b.what} ${T.noRoute}` : `${nameOf(b.target)} ${b.reason === 'removed' ? T.removed : T.few(b.given!, need(b.params!))}`}${maybe(b.certain)}`));
  list(T.untested, r.untested.map(label));
  list(T.changed, r.changed.map((c) => `${T.change[c.change]} ${label(c.id)}`));
  affected(r.items);
  list(T.tests, r.tests.map((t) => t.file + maybe(t.certain)));
  return code;
}

const need = (p: { min: number; max: number | null }): string => (p.max === null ? `${p.min}+` : p.min === p.max ? String(p.min) : `${p.min}-${p.max}`);

/** Testleri kullanıcının kendi Node'uyla çalıştırır. Yalnızca --run yazılınca çağrılır. */
function execute(args: string[], cwd: string, host: Host): Promise<number> {
  return new Promise((ok) => {
    const p = spawn('node', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, ...(host.color ? { FORCE_COLOR: '1' } : {}) } });
    const pipe = (s: NodeJS.ReadableStream, to: (x: string) => void): void => {
      let rest = '';
      s.setEncoding('utf8');
      s.on('data', (d: string) => {
        const parts = (rest + d).split(/\r?\n/);
        rest = parts.pop()!;
        parts.forEach(to);
      });
      s.on('end', () => rest && to(rest));
    };
    pipe(p.stdout, host.out);
    pipe(p.stderr, host.err);
    p.on('error', (e) => (host.err(e.message), ok(1)));
    p.on('close', (c) => ok(c ?? 1));
  });
}
