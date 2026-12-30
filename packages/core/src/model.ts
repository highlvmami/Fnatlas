/** Haritanın veri modeli. Arayüz, terminal ve eklenti yalnızca bu türleri bilir. */
import type { Facts } from './facts.ts';

export type SymbolKind = 'function' | 'method' | 'class' | 'variable' | 'type' | 'member' | 'callback';

export interface FileNode {
  /** Repo köküne göre yol, her zaman "/" ile. */
  path: string;
  lines: number;
  /** Bağlantıları çözülen dillerden biri mi? */
  analyzed: boolean;
  /** Hedefi bulunamayan çağrı sayısı. Gizlenmez, dosya başına gösterilir. */
  unresolved: number;
}

export interface SymbolNode {
  /** `dosya#ad`; aynı ad birden çoksa sonuna `~2` gelir. */
  id: string;
  file: string;
  name: string;
  kind: SymbolKind;
  /** 1'den başlayan satırlar. */
  line: number;
  endLine: number;
  parent: string | null;
  /** Yorum ve boşluk dışındaki içeriğin özeti (iç sembollerinki hariç). */
  hash: string;
  /** Karar noktası sayısı + 1. Yalnızca çalışan kodda; iç sembollerinki hariç. */
  complexity?: number;
  /** Kabul ettiği parametre sayısı; max null ise sınırsız. */
  params?: { min: number; max: number | null };
  exported?: boolean;
}

export type EdgeKind = 'call' | 'ref' | 'type' | 'extends' | 'dispatch' | 'import' | 'http';

/** Bağlantının neden kesin ya da olası sayıldığı. */
export type Reason =
  | 'resolved' // derleyici tek hedef buldu
  | 'dispatch' // arayüz ya da üst sınıf üzerinden; hangi alt sınıf olduğu çalışırken belli olur
  | 'dynamic-key' // nesne[ad]() gibi, ad çalışırken belli olur
  | 'dynamic-import' // import(`./${ad}.js`)
  | 'name' // tür bilgisi yok, yalnızca ad eşleşti
  | 'script-tag' // HTML <script src>
  | 'route' // istek adresi ile sunucudaki adres eşleşti
  | 'manual'; // kullanıcı elle ekledi

export interface Edge {
  from: string;
  to: string;
  kind: EdgeKind;
  certain: boolean;
  reason: Reason;
  /** Kanıt: bağlantının ilk görüldüğü satır. */
  line: number;
  /** Kanıtın dosyası; yazılmamışsa from tarafının dosyasıdır. */
  at?: string;
  count: number;
  /** Çağrı yerleri: [satır, verilen değer sayısı]. Sayısı bilinmeyen (...liste) yerler yazılmaz. */
  calls?: [number, number][];
  /** import: yalnızca tür alıyor, çalışırken bağ kurmuyor. */
  typeOnly?: boolean;
  /** import: aldığını yeniden dışa veriyor. */
  reexport?: boolean;
}

/** Kullanıcının düzeltmesi: bulunamayan bağlantıyı ekler ya da yanlış olanı gizler. */
export interface Fix {
  from: string;
  to: string;
  do: 'add' | 'hide';
}

export interface FileResult {
  file: FileNode;
  symbols: SymbolNode[];
  edges: Edge[];
  /** Dosyanın sembollerin dışında kalan üst düzey kodunun özeti. */
  bodyHash: string;
  /** `x.ad()` ile ulaşılabilecek kodlar: [ad, sembol]. Türü bilinmeyen çağrılarda aday bulmak için. */
  props: [string, string][];
  /** İstek, rota, olay ve SQL bulguları; hiçbiri yoksa yazılmaz. */
  facts?: Facts;
}

export interface ImpactItem {
  id: string;
  /** 0: değişen yer, 1: doğrudan kullanan, 2+: dolaylı. */
  depth: number;
  certain: boolean;
  /** Etkinin geldiği düğüm; değişen yerlerde null. */
  via: string | null;
}

/** Tanımın yeni hâline uymayan çağrı. */
export interface Broken {
  /** Çağıran yer ve satırı. */
  id: string;
  line: number;
  target: string;
  /** route: isteğin gittiği adres ya da yöntem artık yok */
  reason: 'removed' | 'few' | 'many' | 'route';
  /** route: karşılıksız kalan istek */
  what?: string;
  given?: number;
  params?: { min: number; max: number | null };
  certain: boolean;
}

export interface Impact {
  id: number;
  time: number;
  files: string[];
  changed: { id: string; change: 'added' | 'changed' | 'removed' }[];
  items: ImpactItem[];
  broken?: Broken[];
  /** Kayıt algılandıktan sonra hesaplamanın sürdüğü süre (ms). */
  ms: number;
}

export interface PathStep {
  id: string;
  edge: Edge | null;
}

export const fileOf = (id: string): string => {
  const i = id.indexOf('#');
  return i < 0 ? id : id.slice(0, i);
};
export const nameOf = (id: string): string => {
  const i = id.indexOf('#');
  return i < 0 ? (id.split('/').pop() ?? id) : id.slice(i + 1);
};
