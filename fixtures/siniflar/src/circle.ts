import { Shape } from './shape.ts';

const PI = 3.14;
export class Circle extends Shape {
  constructor(private r: number) {
    super('daire');
  }
  area(): number {
    return PI * this.r * this.r;
  }
  get diameter(): number {
    return this.r * 2;
  }
}
