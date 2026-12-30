import { Shape, log } from './shape.ts';

export class Square extends Shape {
  constructor(private side: number) {
    super('kare');
  }
  area(): number {
    return this.side ** 2;
  }
  override label(): string {
    log('kare etiketi');
    return super.label() + '!';
  }
}
