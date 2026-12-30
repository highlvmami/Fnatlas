import { Logger, since } from '@mono/core';
import { now } from '../../core/src/clock.ts';

const log = new Logger();
const opened = now();

export function close(): void {
  log.info(`açık kaldı: ${since(opened)}`);
}
