import { lstatSync } from 'node:fs';
import { join } from 'node:path';

import { whatStays } from '../aside/what-stays.ts';
import { isOfAnotherUser } from '../is-of-another-user.ts';

// What an update or an installation that was cut off has left in the folder of the versions, by its name, as
// that folder is fluxd's own: a folder of this user, and no link. And what a system puts into any folder.
export const isLeftover = (versions: string, name: string): boolean => {
  if (whatStays.isOfTheSystem(name)) return true;
  if (!/^\.new-[A-Za-z0-9]{6}$/u.test(name)) return false;
  const found = lstatSync(join(versions, name));
  return found.isDirectory() && !isOfAnotherUser(found);
};
