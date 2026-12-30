import { Role, Names, type User, type Id } from '~shared';
import { Repo } from '@/repo';

const repo = new Repo<User>();

export function find(id: number): User | undefined;
export function find(name: string): User | undefined;
export function find(key: Id): User | undefined {
  return repo.one(key);
}
export function promote(id: Id): User {
  const u = find(id as string)!;
  return repo.save({ ...u, role: Role.Admin });
}
export const describe = (u: User) => Names.short(u) + (isAdmin(u) ? '*' : '');
function isAdmin(u: User): u is User {
  return u.role === Role.Admin;
}
