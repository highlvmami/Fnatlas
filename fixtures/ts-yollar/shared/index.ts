export enum Role {
  Admin,
  Member,
}
export type Id = string | number;
export interface User {
  id: Id;
  role: Role;
}
export namespace Names {
  export function short(u: User): string {
    return String(u.id).slice(0, 4);
  }
}
