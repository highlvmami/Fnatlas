import type { Audit, Branches, Commit, Comparison, CoverageReport, Pair, Revision, Risk, Score, Timeline, Unused, Violation, Recording, RecordJob } from '@fnatlas/core';
import type { FileResult, Fix, Impact } from '@fnatlas/core/model';

/** Arayüz ile ana süreç arasındaki sözleşme. */
export interface Settings {
  language: 'system' | 'tr' | 'en';
  theme: 'system' | 'light' | 'dark';
  /** Arayüz büyüklüğü, yüzde. */
  scale: 90 | 100 | 110 | 125 | 150;
  motion: 'system' | 'on' | 'off';
  layer: Layer;
  /** Olası bağlantılar haritada ve listelerde görünsün mü? */
  possible: boolean;
  /** Etki kaç adıma kadar gösterilsin? 0: sınırsız. */
  depth: 0 | 1 | 2 | 3;
  editor: 'vscode' | 'vscode-insiders' | 'vscodium' | 'cursor' | 'windsurf';
  reopen: boolean;
  checkUpdates: boolean;
  exclude: string[];
}
/** Kutuların neye göre boyandığı. */
export type Layer = 'none' | 'churn' | 'complexity' | 'tests' | 'coverage' | 'copies' | 'rules' | 'todos';
export const CHOICES = {
  language: ['system', 'tr', 'en'], theme: ['system', 'light', 'dark'], scale: [90, 100, 110, 125, 150], motion: ['system', 'on', 'off'],
  layer: ['none', 'churn', 'complexity', 'tests', 'coverage', 'copies', 'rules', 'todos'], depth: [0, 1, 2, 3], editor: ['vscode', 'vscode-insiders', 'vscodium', 'cursor', 'windsurf'],
} as const satisfies { [K in keyof Settings]?: readonly Settings[K][] };
export const DEFAULT_SETTINGS: Settings = { language: 'system', theme: 'system', scale: 100, motion: 'system', layer: 'none', possible: true, depth: 0, editor: 'vscode', reopen: false, checkUpdates: true, exclude: [] };

/** Çözümleyiciye sorulan, arayüzde hesaplanamayan sorular. */
export interface Queries {
  risk: { args: [base: string]; result: Risk };
  unused: { args: []; result: Unused[] };
  churn: { args: []; result: Record<string, number> };
  dirty: { args: []; result: string[] };
  audit: { args: []; result: Audit };
  timeline: { args: []; result: Timeline };
  together: { args: []; result: Pair[] };
  evolution: { args: [id: string]; result: Revision[] };
  scores: { args: []; result: (Commit & { nth: number; score: Score | null; known: boolean })[] };
  coverage: { args: []; result: CoverageReport | null };
  branches: { args: []; result: Branches };
  /** Kaydedilebilecek betikler ve son çalışma kaydı. */
  recordings: { args: []; result: { scripts: { dir: string; name: string; command: string }[]; last: Recording | null } };
}
export type QueryResult<T> = { ok: T } | { error: string };

/** Bir yere yazılan not ve etiketleri. */
export interface Note {
  text: string;
  tags: string[];
}
/** Haritada sırayla gezilen duraklar. */
export interface Tour {
  name: string;
  stops: { id: string; text: string }[];
}
export interface Notebook {
  notes: Record<string, Note>;
  tours: Tour[];
  /** Elle yerleştirilen kutuların üst kutu içindeki yeri. */
  moves: Record<string, [x: number, y: number]>;
}
/** Repo başına saklanan yer: yeniden açılınca kalınan yerden sürer. */
export interface Kept extends Partial<Notebook> {
  trail: string[];
  selected: string | null;
  /** Kamera ve o andaki haritanın boyu; boy değiştiyse kamera geri yüklenmez. */
  view: { x: number; y: number; z: number; w: number; h: number } | null;
  /** Kontrol listeleri: liste → işaretlenen yer → işaretlendiği andaki durum. */
  checks: Record<string, Record<string, string>>;
}
/** Mini pencerenin gösterdiği son kayıt. */
export interface Last {
  repo: string | null;
  impact: Impact | null;
  settings: Settings;
}

export interface Recent {
  /** Klasör; birden çok repoda klasörlerin ` + ` ile birleşimi. */
  path: string;
  name: string;
  /** Birden çok repoda klasörler. */
  dirs?: string[];
}
export type UpdateState =
  | { state: 'idle' | 'checking' | 'latest' | 'none' | 'private' | 'dev' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string };

export type AppEvent =
  /** Kısa bir uyarı; key çeviri anahtarıdır. */
  | { type: 'notice'; key: 'repo.apart' }
  | { type: 'opening'; path: string; name: string; dirs: string[] }
  | { type: 'progress'; stage: 'list' | 'outline' | 'link' | 'save'; done: number; total: number }
  | { type: 'opened'; path: string; name: string; files: FileResult[]; impacts: Impact[]; fixes: Fix[]; kept: Kept | null; ms: number; cached: boolean }
  /** time: kaydın algılandığı an (Date.now) */
  | { type: 'patch'; files: FileResult[]; deleted: string[]; impact: Impact | null; /** Bu kayıttaki dosyaların uymadığı mimari kurallar. */ broke: Violation[]; time: number }
  | { type: 'failed'; message: string }
  /** Kullanıcının başlattığı test çalıştırması. code: null ise durduruldu. */
  | { type: 'test'; state: 'start'; files: number }
  | { type: 'test'; state: 'output'; text: string }
  | { type: 'test'; state: 'done'; code: number | null; unknown: string[] }
  /** Kullanıcının başlattığı puan geçmişi hesabı. */
  | { type: 'score'; state: 'start' | 'done' | 'stopped' }
  | { type: 'score'; state: 'point'; hash: string; score: Score | null; done: number; total: number }
  | { type: 'score'; state: 'failed'; message: string }
  /** Kullanıcının başlattığı branch karşılaştırması. */
  | { type: 'compare'; state: 'step'; done: number; total: number }
  | { type: 'compare'; state: 'done'; result: Comparison }
  | { type: 'compare'; state: 'failed'; message: string }
  /** Kullanıcının başlattığı çalışma kaydı. */
  | { type: 'record'; state: 'start'; what: string }
  | { type: 'record'; state: 'step'; at: number; ids: string[] }
  | { type: 'record'; state: 'output'; text: string }
  | { type: 'record'; state: 'done'; recording: Recording; code: number | null }
  | { type: 'record'; state: 'failed'; message: string }
  /** Dışarıdan (terminal, VS Code) istenen yer. */
  | { type: 'goto'; place: string }
  | { type: 'mini'; open: boolean }
  | { type: 'update'; update: UpdateState }
  | { type: 'settings'; settings: Settings };

export interface Bridge {
  invoke: {
    (method: 'init'): Promise<{ version: string; locale: string; /** Bir repo açılıyor. */ busy: boolean; settings: Settings; recents: Recent[]; update: UpdateState }>;
    (method: 'pickFolder' | 'checkUpdate' | 'installUpdate' | 'clearImpacts' | 'openReleases'): Promise<void>;
    (method: 'openRecent' | 'forgetRecent', path: string): Promise<void>;
    /** Açık haritaya bir repo daha ekler; klasörü kullanıcı seçer. */
    (method: 'addRepo'): Promise<void>;
    (method: 'dropRepo', dir: string): Promise<void>;
    (method: 'recents'): Promise<Recent[]>;
    (method: 'source', file: string): Promise<string | null>;
    (method: 'openInEditor', file: string, line: number): Promise<boolean>;
    (method: 'saveSettings', settings: Settings): Promise<void>;
    <N extends keyof Queries>(method: 'query', name: N, ...args: Queries[N]['args']): Promise<QueryResult<Queries[N]['result']>>;
    (method: 'runTests', files: string[]): Promise<void>;
    (method: 'stopTests' | 'startScores' | 'stopScores' | 'stopCompare'): Promise<void>;
    (method: 'startCompare', a: string, b: string): Promise<void>;
    /** Dil değişince arayüzü yeniden kurar. */
    (method: 'reload'): Promise<void>;
    /** Terminal komutunun kurulu olup olmadığı; install verilirse kurar ya da kaldırır. */
    (method: 'terminal', install?: boolean): Promise<boolean>;
    (method: 'installExtension'): Promise<boolean>;
    (method: 'record', job: RecordJob): Promise<void>;
    (method: 'stopRecord'): Promise<void>;
    (method: 'viewer'): Promise<{ js: string; css: string }>;
    /** Kullanıcının seçtiği yere kaydeder; vazgeçilirse null döner. */
    (method: 'saveFile', name: string, data: string | Uint8Array): Promise<string | null>;
    (method: 'copy', text: string): Promise<void>;
    (method: 'keep', repo: string, kept: Kept): Promise<void>;
    (method: 'setFixes', fixes: Fix[]): Promise<void>;
    /** Mini pencereyi açar ya da kapatır. */
    (method: 'mini'): Promise<void>;
  };
  openDropped: (file: File) => Promise<void>;
  on: (cb: (e: AppEvent) => void) => void;
}

/** Mini pencerenin sınırlı kapısı. */
export interface MiniBridge {
  invoke: {
    (method: 'miniInit'): Promise<{ locale: string; last: Last }>;
    (method: 'miniGo', place: string): Promise<void>;
    (method: 'miniClose'): Promise<void>;
  };
  on: (cb: (e: Last) => void) => void;
}
