import type { Stats } from 'node:fs';

import { isOfAnotherUser } from '../is-of-another-user.ts';

// Whoever else can write there can put another program in the place of one that was checked. Others may
// read it: nothing in a release is secret.
export const isOnlyOurs = (found: Stats): boolean =>
  !isOfAnotherUser(found) && (found.mode & 0o022) === 0;
