import type { Id } from '~shared';

export class Repo<T extends { id: Id }> {
  #rows = new Map<Id, T>();
  save(row: T): T {
    this.#rows.set(row.id, row);
    return this.#touch(row);
  }
  #touch(row: T): T {
    return row;
  }
  one(id: Id): T | undefined {
    return this.#rows.get(id);
  }
}
