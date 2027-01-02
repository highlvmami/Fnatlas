import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';
import { audit, compare, createCompiler7, cycles, diagram, drop, Engine, evolution, fileOf, git, keepScores, keptScores, mermaid, nameOf, risk, rules, RULES_FILE, scoreAt, scoreHistory, Store, svg, testRuns, together, unused, type Risk, type Score } from '@fnatlas/core';
import { summary } from './pr.ts';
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
const FLAGS = new Set(['--staged', '--json', '--all', '--run', '--history', '--diff', '--svg', '--tests', '--help', '-h', '--version']);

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
    if (!['risk', 'impact', 'path', 'unused', 'cycles', 'api', 'table', 'alerts', 'tests', 'serve', 'score', 'copies', 'rules', 'packages', 'todos', 'together', 'history', 'without', 'compare', 'diagram', 'pr'].includes(command)) throw new Stop(T.unknown(command));
    const fail = opt.get('--fail-on');
    if (fail !== undefined && fail !== 'medium' && fail !== 'high') throw new Stop(T.badOption(`--fail-on ${fail}`));

    const root = await git(cwd, ['rev-parse', '--show-toplevel']).then((s) => path.resolve(s.trim()), () => (['risk', 'pr', 'tests', 'together', 'history', 'compare'].includes(command) || (command === 'score' && (rest[0] || opt.has('--history'))) ? Promise.reject(new Stop(T.git)) : cwd));
    if (command === 'compare') return await versus(root, rest, opt, host, T);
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
      return await commands(command, rest, opt, engine, cwd, host, T, store);
    } finally {
      engine.close();
    }
  } catch (e) {
    host.err(e instanceof Stop ? e.message : `fnatlas: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
    return 2;
  }
}

async function commands(command: string, args: string[], opt: Map<string, string>, engine: Engine, cwd: string, host: Host, T: (typeof TEXT)[Lang], store?: Store): Promise<number> {
  const { graph, root } = engine;
  const rest = args[0];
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
  if (command === 'diagram') {
    const d = diagram(graph, { title: path.basename(root), tests: opt.has('--tests') });
    if (json) return print(d);
    host.out((opt.has('--svg') ? svg(d, { files: T.files, hidden: T.weak }) : mermaid(d, T.files)).trimEnd());
    return 0;
  }
  if (command === 'without') {
    const d = drop(graph, place(args[0], '<yer>'));
    if (json) return print(d);
    host.out(label(d.id));
    list(T.breaks, d.uses.map((u) => `${paint(31, `${u.file}:${u.line}`)}  ${nameOf(u.id)} → ${nameOf(u.target)}${maybe(u.certain)}`));
    list(`${T.lonely} (${T.maybe})`, d.lonely.map(label));
    list(`${T.affected}, ${T.indirect}`, d.items.filter((i) => i.depth > 1).map((i) => label(i.id) + maybe(i.certain)));
    list(T.tests, d.tests.map((t) => t.file + maybe(t.certain)));
    if (!d.uses.length) host.out(T.free);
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

  const day = (time: number): string => new Date(time * 1000).toISOString().slice(0, 10);
  if (command === 'score') {
    const how = { createCompiler: (r: string, g: Parameters<typeof createCompiler7>[1]) => createCompiler7(r, g, host.compiler), exclude: host.exclude ?? [] };
    if (opt.has('--history')) {
      const have = keptScores(store, how.exclude), all: { hash: string; time: number; subject: string; value: number | null }[] = [];
      for await (const p of scoreHistory(root, 10, how, have)) {
        have[p.hash] = p.score;
        if (store) keepScores(store, how.exclude, have);
        all.push({ hash: p.hash, time: p.time, subject: p.subject, value: p.score?.value ?? null });
        if (!json) host.out(`${day(p.time)}  ${p.score ? String(p.score.value).padStart(3) : '  -'}  ${p.hash.slice(0, 7)}  ${dim(p.subject)}`);
      }
      return json ? print(all) : 0;
    }
    let s: Score | null;
    if (rest) {
      const hash = await git(root, ['rev-parse', '--verify', '--end-of-options', `${rest}^{commit}`]).then((x) => x.trim(), () => Promise.reject(new Stop(T.noPlace(rest))));
      s = await scoreAt(root, hash, how);
    } else s = audit(engine).score;
    if (json) return print(s);
    if (!s) return host.out(T.none), 0;
    host.out(`${paint(1, T.score)}: ${paint(s.value >= 75 ? 32 : s.value >= 50 ? 33 : 31, `${s.value}/100`)}`);
    for (const p of s.parts) host.out(`  ${(p.lost ? `-${p.lost}` : '0').padStart(6)} / ${p.weight}  ${T.part[p.key]}: ${T.share(p.share, p.bad, p.of)}  ${dim(T.full(p.full))}`);
    host.out(dim(T.formula));
    return 0;
  }
  if (command === 'copies') {
    const c = audit(engine).copies;
    if (json) return print(c);
    if (!c.length) host.out(T.none);
    for (const x of c.slice(0, max)) host.out(`${paint(1, T.lines(x.lines))}  ${dim(x.certain ? T.same : T.similar)}\n${x.places.map((p) => `  ${p.file}:${p.line}-${p.endLine}`).join('\n')}`);
    if (c.length > max) host.out(dim(T.more(c.length - max)));
    return 0;
  }
  if (command === 'rules') {
    const r = rules(engine), code = r.error || r.violations.some((v) => v.certain) ? 1 : 0;
    if (json) return print(r), code;
    if (!r.exists) return host.out(T.noRules(RULES_FILE)), 0;
    if (r.error) return host.err(`${RULES_FILE}: ${r.error}`), 2;
    for (const x of r.rules) {
      if (!x.count) host.out(`${paint(32, '✓')} ${x.name}`);
      else list(`${paint(31, '✕')} ${x.name}`, r.violations.filter((v) => v.rule === x.name).map((v) => `${v.at}:${v.line}  ${nameOf(v.from)} → ${v.to}${maybe(v.certain)}`));
    }
    return code;
  }
  if (command === 'packages') {
    const p = audit(engine).packs, idle = p.packs.filter((x) => x.state === 'unused');
    if (json) return print(p);
    if (!p.packs.length && !p.missing.length) return host.out(T.none), 0;
    list(T.packs, p.packs.filter((x) => x.state !== 'unused').map((x) => `${x.name}  ${dim(x.users.length ? T.files(x.users.length) : T.mentioned)}`));
    list(`${T.idle} (${T.maybe})`, idle.map((x) => `${x.name}  ${dim(x.file)}`));
    list(T.undeclared, p.missing.map((x) => `${x.name}  ${dim(x.users.slice(0, 3).join(', '))}`));
    return 0;
  }
  if (command === 'todos') {
    const t = audit(engine).todos;
    if (json) return print(t);
    if (!t.length) host.out(T.none);
    return list('TODO', t.map((x) => `${x.tag}  ${x.text || '…'}  ${dim(`${x.file}:${x.line}`)}`)), 0;
  }
  if (command === 'together') {
    const file = rest ? fileOf(place(rest, '')) : null;
    const p = (await together(root, (f) => graph.has(f))).filter((x) => !file || x.a === file || x.b === file);
    if (json) return print(p);
    if (!p.length) host.out(T.none);
    for (const x of p.slice(0, max)) host.out(`${x.a} ↔ ${x.b}  ${dim(T.both(x.n, x.na, x.nb))}`);
    if (p.length > max) host.out(dim(T.more(p.length - max)));
    return 0;
  }
  if (command === 'history') {
    const id = place(rest, '<yer>');
    if (!graph.symbols.has(id)) throw new Stop(T.needSymbol(id));
    const h = await evolution(engine, id);
    if (json) return print(h);
    if (!h.length) return host.out(T.noHistory), 0;
    for (const r of h.slice(0, max)) {
      host.out(`${day(r.time)}  ${r.hash.slice(0, 7)}  ${r.subject}  ${dim(r.author)}`);
      if (opt.has('--diff')) for (const l of r.diff) host.out(`    ${l.startsWith('+') ? paint(32, l) : l.startsWith('-') ? paint(31, l) : dim(l)}`);
      if (r.movedFrom) host.out(`    ${T.moved(`${r.movedFrom.file}#${r.movedFrom.name}`)}  ${paint(33, `(${T.maybe})`)}`);
    }
    if (h.length > max) host.out(dim(T.more(h.length - max)));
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

  const r = await risk(engine, opt.get('--base') ?? (command === 'pr' ? 'HEAD^1' : 'HEAD'), opt.has('--staged'));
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
  if (command === 'pr') return host.out(summary(r, graph, T === TEXT.tr ? 'tr' : 'en')), code;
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

/** İki branch'in karşılaştırılması; açık klasör taranmaz. Kesin sorun varsa çıkış kodu 1. */
async function versus(root: string, args: string[], opt: Map<string, string>, host: Host, T: (typeof TEXT)[Lang]): Promise<number> {
  if (!args[0]) throw new Stop(T.need('<branch>'));
  if (!opt.has('--json')) host.err(T.scanning);
  const r = await compare(root, args[0], args[1] ?? 'HEAD', { createCompiler: (d, g) => createCompiler7(d, g, host.compiler), exclude: host.exclude ?? [] });
  const code = r.clashes.some((c) => c.certain && (c.kind === 'gone' || c.kind === 'call')) ? 1 : 0;
  if (opt.has('--json')) return host.out(JSON.stringify(r, null, 2)), code;
  const paint = (n: number, s: string): string => (host.color ? `\x1b[${n}m${s}\x1b[0m` : s), max = opt.has('--all') ? Infinity : 12;
  for (const s of r.sides) host.out(`${paint(1, s.name)}: ${T.side(s.commits, s.files.length, s.changed.length, s.items.filter((i) => i.depth > 0).length)}`);
  for (const kind of ['gone', 'call', 'same', 'touch'] as const) {
    const some = r.clashes.filter((c) => c.kind === kind);
    if (!some.length) continue;
    host.out(`\n${paint(1, T.clash[kind])} (${some.length})`);
    for (const c of some.slice(0, max)) host.out(`  ${r.sides[c.side].name}  ${fileOf(c.id)}:${c.line}  ${nameOf(c.id)}${c.kind === 'same' ? '' : ` → ${nameOf(c.target)}`}${c.params ? `  ${T.few(c.given!, need(c.params))}` : ''}${c.certain ? '' : `  ${paint(33, `(${T.maybe})`)}`}`);
    if (some.length > max) host.out(`  ${paint(90, T.more(some.length - max))}`);
  }
  if (!r.clashes.length) host.out(T.noClash);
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
