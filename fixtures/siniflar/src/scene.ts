import type { Drawable } from './shape.ts';
import { Circle } from './circle.ts';
import { Square } from './square.ts';

export class Scene {
  private items: Drawable[] = [];
  add(item: Drawable): this {
    this.items.push(item);
    return this;
  }
  render = (): string => {
    return this.items.map((i) => i.draw(1)).join('\n');
  };
}
export function demo(): string {
  const c = new Circle(2);
  const scene = new Scene().add(c).add(new Square(c.diameter));
  return scene.render();
}
