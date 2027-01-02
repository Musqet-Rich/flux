import { readFileSync } from 'node:fs';

// Whether this file is the member list of a box, by the name that `members-file.ts` puts into its head. An empty
// one is none: a fluxd that is started on half a box leaves that. Only looks.
export const isMemberList = (path: string): boolean => {
  try {
    const file = readFileSync(path);
    return (
      file.toString('latin1', 0, 15) === 'SQLite format 3' &&
      file.toString('latin1', 68, 72) === 'FLXM'
    );
  } catch {
    return false;
  }
};
