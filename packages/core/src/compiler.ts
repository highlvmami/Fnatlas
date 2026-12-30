import type { SyntaxKind } from 'typescript/ast';
import type { Group } from './config.ts';

/** Düğüm türlerinin numaraları derleyici sürümüne göre değişir; adları aynıdır. */
export type Kinds = typeof SyntaxKind;

/** İki derleyici sürümünün ortak yüzü. Çözümleyici yalnızca bunu kullanır. */
export interface AstNode {
  readonly kind: number;
  readonly pos: number;
  readonly end: number;
  readonly parent: AstNode;
  forEachChild<T>(cb: (n: AstNode) => T | undefined): T | undefined;
  getStart(sf?: AstNode): number;
  // Düğüm türüne göre değişen alanlar
  readonly [field: string]: any;
}
export interface Decl {
  /** Repo köküne göre yol. */
  file: string;
  kind: number;
  pos: number;
  end: number;
  node: AstNode;
}
export interface Resolved {
  /** Repodaki tanımlar; boşsa hedef repo dışındadır (kütüphane, tarayıcı). */
  decls: Decl[];
}
export interface Ast {
  root: AstNode;
  text: string;
  /** Svelte ve Vue: kodun dışında kalan şablon ve stil. */
  markup?: string;
}
export interface Compiler {
  readonly version: string;
  readonly K: Kinds;
  ast(file: string): Ast | null;
  /** Bulunamayanlar null döner. */
  resolve(file: string, nodes: AstNode[]): (Resolved | null)[];
  update(change: { changed: string[]; created: string[]; deleted: string[] }, groups: Group[]): void;
  close(): void;
}
export type CompilerFactory = (root: string, groups: Group[]) => Compiler;

/** `a: b`, `module.exports = b`, `export default b` gibi tanımlarda b'nin düğümü. */
export function aliasTarget(node: AstNode, K: Kinds): AstNode | undefined {
  const value: AstNode | undefined =
    node.kind === K.PropertyAssignment ? node.initializer : node.kind === K.BinaryExpression ? node.right : node.kind === K.ExportAssignment ? node.expression : undefined;
  if (!value) return undefined;
  if (value.kind === K.Identifier) return value;
  return value.kind === K.PropertyAccessExpression ? value.name : undefined;
}
