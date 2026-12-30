import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import type { Lens, Place } from '@fnatlas/cli/serve';

export type { Lens, Place };

/** Programın çözümleyicisini ayrı süreçte çalıştırır ve onunla yerel bir kanaldan konuşur. */
export class Client {
  root = '';
  readonly ready: Promise<void>;
  private socket: net.Socket | null = null;
  private readonly server: net.Server;
  private readonly process: ChildProcess;
  private readonly waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  private next = 1;

  constructor(exe: string, before: string[], folder: string, onSettled: () => void, onEnd: () => void) {
    const pipe = `\\\\.\\pipe\\fnatlas-${randomUUID()}`;
    let open!: () => void, fail!: (e: Error) => void;
    this.ready = new Promise((ok, no) => ((open = ok), (fail = no)));
    this.ready.catch(() => {});
    this.server = net.createServer((s) => {
      if (this.socket) return void s.destroy();
      this.socket = s;
      s.setEncoding('utf8');
      let rest = '';
      s.on('data', (d: string) => {
        const lines = (rest + d).split('\n');
        rest = lines.pop()!;
        for (const l of lines) {
          const m = JSON.parse(l) as { id?: number; ok?: unknown; error?: string; ready?: true; settled?: true; root?: string };
          if (m.ready) (this.root = m.root!), open();
          else if (m.settled) onSettled();
          else {
            const w = this.waiting.get(m.id!);
            this.waiting.delete(m.id!);
            if (m.error !== undefined) w?.no(new Error(m.error));
            else w?.ok(m.ok);
          }
        }
      });
      s.on('error', () => {});
    });
    this.server.listen(pipe);
    this.process = spawn(exe, [...before, '--cli', '-C', folder, 'serve', pipe], { windowsHide: true, stdio: 'ignore' });
    const ended = (): void => {
      fail(new Error('kapandı'));
      for (const w of this.waiting.values()) w.no(new Error('kapandı'));
      this.waiting.clear();
      this.server.close();
      onEnd();
    };
    this.process.once('error', ended);
    this.process.once('exit', ended);
  }
  private async ask<T>(m: Record<string, unknown>): Promise<T> {
    await this.ready;
    return new Promise<T>((ok, no) => {
      const id = this.next++;
      this.waiting.set(id, { ok: ok as (v: unknown) => void, no });
      this.socket!.write(JSON.stringify({ id, ...m }) + '\n');
    });
  }
  lens = (file: string): Promise<Lens[]> => this.ask({ method: 'lens', file });
  impact = (symbol: string): Promise<Place[]> => this.ask({ method: 'impact', symbol });
  saved = (files: string[]): Promise<{ changed: boolean }> => this.ask({ method: 'saved', files });
  /** Kanal kapanınca karşı taraf kendiliğinden biter. */
  close(): void {
    this.socket?.destroy();
    this.server.close();
    if (!this.socket) this.process.kill();
  }
}

/** Kaydedilmemiş belgede satırlar kayar: tanımın kayıttaki satırına en yakın aynı satır bulunur. */
export function locate(saved: string[], now: string[], line: number): number | null {
  const text = saved[line - 1];
  if (text === undefined) return null;
  for (let d = 0; d < Math.max(now.length, line); d++) {
    if (now[line - 1 - d] === text) return line - d;
    if (now[line - 1 + d] === text) return line + d;
  }
  return null;
}
