import type { Git } from '../repos/open-git.ts';
import { placeOf } from '../repos/place-of.ts';
import { RepoError } from '../repos/repo-error.ts';
import { whatWouldGo } from '../repos/what-would-go.ts';
import { type Seen, seenIn } from './seen-in.ts';
import { takeEmpty } from './take-empty.ts';

const unknown =
  'Its removal had begun, and git does not know it any more or cannot be asked, so nobody can say what is in it.';

// Whether a worktree whose removal had begun may go, where it lies now. fluxd has looked at it before that, but
// something may have been put into it since. Files that are gone already say nothing against it. Changes nothing.
export const lookAtBegun = async (git: Git, put: string, disk: bigint): Promise<Seen> => {
  if (takeEmpty.namesIn(put)?.length === 0) return seenIn(put, [], disk);
  try {
    const place = await placeOf(git, put);
    if (!place) return { why: unknown };
    const its = { folder: put, own: place.own, merged: [], isCutOff: true };
    const found = await whatWouldGo(git, its);
    return 'why' in found ? found : seenIn(put, found.ignored, disk);
  } catch (error) {
    if (!(error instanceof RepoError)) throw error;
    return { why: error.message };
  }
};
