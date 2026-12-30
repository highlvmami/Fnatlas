import { now } from './clock.ts';
export class Logger {
  info(msg: string): void {
    this.write('info', msg);
  }
  private write(level: string, msg: string): void {
    console.log(now(), level, msg);
  }
}
