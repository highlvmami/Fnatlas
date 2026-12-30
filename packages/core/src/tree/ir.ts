/** Python, Go ve C# için ortak ara biçim. Her dilin okuyucusu bunu üretir, bağlantıları tek bir çözücü bulur. */
import type { SymbolNode } from '../model.ts';

export type Lang = 'python' | 'go' | 'csharp';
export const langOf = (f: string): Lang | null => (/\.py$/i.test(f) ? 'python' : /\.go$/i.test(f) ? 'go' : /\.cs$/i.test(f) ? 'csharp' : null);

/** Türün yazılışı. Adı `*` ile başlayanlar yapı taşıdır: *list, *map, *tup, *fn (son değer dönüş), *cls, *ext, *any. */
export interface T { n: string[]; p: number; a?: T[] }

export type Ex =
  | { k: 'id'; n: string; p: number; a?: T[] }
  | { k: 'mem'; o: Ex; n: string; p: number; a?: T[] }
  /** c: verilen değer sayısı, bilinmiyorsa null */
  | { k: 'call'; f: Ex; a: Ex[]; c: number | null; p: number }
  | { k: 'new'; t: T | null; a: Ex[]; c: number | null; i: Ex[]; p: number }
  | { k: 'lit'; n?: string }
  | { k: 'at'; o: Ex; i: Ex[]; p?: number }
  | { k: 'wait'; o: Ex }
  | { k: 'fn'; ps: Param[]; b: St[] }
  | { k: 'cast'; t: T; o: Ex | null }
  /** Hepsine bakılır, türü bilinmez (işlem sonucu). */
  | { k: 'seq'; a: Ex[] }
  /** Türü, bilinen ilk seçeneğin türüdür; `x` yalnızca bakılır. */
  | { k: 'or'; a: Ex[]; x?: Ex }
  | { k: 'list'; a: Ex[] }
  | { k: 'map'; a: Ex[]; v: Ex[] }
  | { k: 'tup'; a: Ex[] }
  | { k: 'comp'; b: St[]; v: Ex; w: 'list' | 'map' | 'one' }
  | { k: 'let'; s: St & { k: 'let' }; out?: boolean }
  | { k: 'type'; t: T }
  | { k: 'this' }
  | { k: 'super' };

export type St =
  | { k: 'ex'; e: Ex }
  | { k: 'ret'; e: Ex }
  | { k: 'yield'; e: Ex }
  /** is: sırayla ata; each: içinde dolaş; tuple: tek değeri parçala; range: Go'da (sıra, öğe) */
  | { k: 'let'; n: string[]; t?: T | undefined; v?: Ex | undefined; how: 'is' | 'each' | 'tuple' | 'range' }
  | { k: 'blk'; b: St[] }
  /** self.ad = değer */
  | { k: 'setf'; n: string; t?: T | undefined; v?: Ex | undefined }
  | { k: 'def'; d: Def }
  | { k: 'glob'; n: string[] }
  | { k: 'use'; u: Use };

export interface Param { n: string; t?: T | undefined; opt?: boolean; rest?: boolean }
export interface Def {
  id: string;
  n: string;
  file: string;
  /** İçinde tanımlandığı tür. */
  own?: TypeD | undefined;
  /** Go: alıcının adı ve türü; Python: ilk parametrenin adı. */
  self?: string | undefined;
  recv?: string | undefined;
  ps: Param[];
  r?: T | undefined;
  b: St[];
  gens?: { n: string; t?: T | undefined }[] | undefined;
  st?: boolean;
  prop?: boolean;
  /** C#: ilk değeri genişlettiği türdür. */
  ext?: boolean;
  over?: boolean;
  /** Ek açıklama, süsleyici ve varsayılan değerler. */
  pre: Ex[];
}
export interface Field { n: string; t?: T | undefined; v?: Ex | undefined; st?: boolean }
export interface TypeD {
  id: string;
  n: string;
  file: string;
  ns: string;
  kind: 'class' | 'interface' | 'enum' | 'alias' | 'delegate';
  outer?: TypeD | undefined;
  bases: T[];
  gens: { n: string; t?: T | undefined }[];
  defs: Def[];
  fields: Field[];
  /** Sembolü olmayan kod: kurucu, işleç, sınıf gövdesi. Türün kendisine yazılır. */
  loose: Def[];
  /** alias ve delegate: karşılığı ya da dönüşü. */
  t?: T | undefined;
  pre: Ex[];
  body: St[];
  p: number;
}
export interface Use {
  path: string;
  /** Kodda geçen ad. */
  as: string;
  /** from path import name */
  name?: string;
  star?: boolean;
  st?: boolean;
  global?: boolean;
  p: number;
}
export interface Val { id: string; n: string; t?: T | undefined; v?: Ex | undefined; how: 'is' | 'tuple'; i: number }
export interface Unit {
  file: string;
  lang: Lang;
  lines: number;
  lineAt: (p: number) => number;
  symbols: SymbolNode[];
  bodyHash: string;
  pkg: string;
  uses: Use[];
  types: TypeD[];
  defs: Def[];
  vals: Val[];
  body: St[];
}
