import * as users from '@/services/users';
import { describe } from './services/users';

const fn: typeof users.promote = users.promote;
export const report = () => describe(fn(1));
export const lookup = (id: number) => users?.find(id);
