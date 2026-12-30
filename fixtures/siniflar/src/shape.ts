export interface Drawable {
  draw(depth: number): string;
}
export abstract class Shape implements Drawable {
  static count = 0;
  constructor(protected name: string) {
    Shape.register(this);
  }
  static register(s: Shape): void {
    Shape.count++;
    log(s.label());
  }
  abstract area(): number;
  label(): string {
    return `${this.name}: ${this.area()}`;
  }
  draw(depth: number): string {
    return ' '.repeat(depth) + this.label();
  }
}
export function log(s: string): void {
  console.log(s);
}
