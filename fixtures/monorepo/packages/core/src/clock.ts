export const now = (): number => Date.now();
export function since(t: number): number {
  return now() - t;
}
