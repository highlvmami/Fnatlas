import net from 'node:net';
import type { Engine } from '@fnatlas/core';

/** Eklentinin satır başına bir JSON olarak gönderdiği istekler. */
export type Request = { id: number } & (
  | { method: 'lens'; file: string } // dosyadaki fonksiyonların etkisi
  | { method: 'impact'; symbol: string }
  | { method: 'saved'; files: string[] } // kaydedilen, silinen ya da eklenen dosyalar
);
export interface Lens {
  id: string;
  name: string;
  line: number;
  /** Bu yer değişse etkilenen yer sayısı ve bunlardan olası olanlar. */
  affected: number;
  possible: number;
}
export interface Place {
  id: string;
  file: string;
  line: number;
  depth: number;
  certain: boolean;
}

export function answer(engine: Engine, r: Request): unknown {
  const { graph } = engine;
  if (r.method === 'lens')
    return (graph.results.get(r.file)?.symbols ?? []).filter((s) => s.kind === 'function' || s.kind === 'method' || s.kind === 'class').map((s): Lens => {
      const items = graph.impact([s.id]).filter((i) => i.depth > 0);
      return { id: s.id, name: s.name, line: s.line, affected: items.length, possible: items.filter((i) => !i.certain).length };
    });
  if (r.method === 'impact')
    return graph.impact([r.symbol]).filter((i) => i.depth > 0).map((i): Place => ({ id: i.id, file: i.id.split('#')[0]!, line: graph.symbols.get(i.id)?.line ?? 1, depth: i.depth, certain: i.certain }));
  return engine.apply(r.files).then((x) => ({ changed: x.files.length > 0 }));
}

/** Eklentinin açtığı kanala bağlanır; kanal kapanınca biter. */
export function serve(engine: Engine, pipe: string): Promise<number> {
  return new Promise((done) => {
    const socket = net.connect(pipe);
    let rest = '', queue = Promise.resolve(), idle: NodeJS.Timeout | undefined;
    const send = (v: unknown): void => void (socket.destroyed || socket.write(JSON.stringify(v) + '\n'));
    // Dolaylı dosyalar boş zamanda yenilenir; sonuç değişirse eklenti sayıları tazeler.
    let news = false;
    const rested = (wait = 200): void => {
      clearTimeout(idle);
      idle = setTimeout(() => void (queue = queue.then(() => {
        const { files, left } = engine.settle(25);
        news ||= files.length > 0;
        if (left) rested(5);
        else if (news) (news = false), send({ settled: true });
      })), wait);
    };
    socket.setEncoding('utf8');
    socket.on('connect', () => send({ ready: true, root: engine.root }));
    socket.on('data', (d: string) => {
      const lines = (rest + d).split('\n');
      rest = lines.pop()!;
      for (const l of lines)
        queue = queue.then(async () => {
          const r = JSON.parse(l) as Request;
          clearTimeout(idle);
          try {
            send({ id: r.id, ok: await answer(engine, r) });
          } catch (e) {
            send({ id: r.id, error: e instanceof Error ? e.message : String(e) });
          }
          rested();
        });
    });
    socket.on('error', () => {});
    socket.on('close', () => (clearTimeout(idle), done(0)));
  });
}
