import type { FileResult, Impact } from '@fnatlas/core/model';

/** Arayüz ile ana süreç arasındaki sözleşme. */
export interface Settings {
  theme: 'system' | 'light' | 'dark';
  motion: 'system' | 'on' | 'off';
  checkUpdates: boolean;
  exclude: string[];
}
export const DEFAULT_SETTINGS: Settings = { theme: 'system', motion: 'system', checkUpdates: true, exclude: [] };

export interface Recent {
  path: string;
  name: string;
}
export type UpdateState =
  | { state: 'idle' | 'checking' | 'latest' | 'none' | 'private' | 'dev' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string };

export type AppEvent =
  | { type: 'opening'; path: string; name: string }
  | { type: 'progress'; stage: 'list' | 'outline' | 'link' | 'save'; done: number; total: number }
  | { type: 'opened'; path: string; name: string; files: FileResult[]; impacts: Impact[]; ms: number; cached: boolean }
  /** time: kaydın algılandığı an (Date.now) */
  | { type: 'patch'; files: FileResult[]; deleted: string[]; impact: Impact | null; time: number }
  | { type: 'failed'; message: string }
  | { type: 'update'; update: UpdateState }
  | { type: 'settings'; settings: Settings };

export interface Bridge {
  invoke: {
    (method: 'init'): Promise<{ version: string; settings: Settings; recents: Recent[]; update: UpdateState }>;
    (method: 'pickFolder' | 'checkUpdate' | 'installUpdate' | 'clearImpacts' | 'openReleases'): Promise<void>;
    (method: 'openRecent' | 'forgetRecent', path: string): Promise<void>;
    (method: 'recents'): Promise<Recent[]>;
    (method: 'source', file: string): Promise<string | null>;
    (method: 'openInEditor', file: string, line: number): Promise<boolean>;
    (method: 'saveSettings', settings: Settings): Promise<void>;
  };
  openDropped: (file: File) => Promise<void>;
  on: (cb: (e: AppEvent) => void) => void;
}
