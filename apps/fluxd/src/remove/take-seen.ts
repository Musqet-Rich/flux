import { errorCode } from '../error-code.ts';
import { gitRecord } from '../repos/git-record.ts';
import type { OwnWorktrees, Standing } from '../repos/own-worktrees.ts';
import { worktreeLock } from '../repos/worktree-lock.ts';
import { clearFolder } from './clear-folder.ts';
import { halfMade } from './half-made.ts';
import type { Going, WorktreesLooked } from './look-at-worktrees.ts';
import { type Looking, seenByGit } from './seen-by-git.ts';
import { whyKept } from './why-kept.ts';
import { withEach } from './with-each.ts';

export interface Kept {
  readonly folder: string;
  readonly why: string;
  // The name that git knows it by, if its removal had begun.
  readonly was: string;
}

type Left = ReturnType<OwnWorktrees['left']>[number];

// git is told of these once they are gone, by the note of each.
const takeBegun = async (
  { git, places: { notes, isThere }, disk }: Looking,
  { put, was }: Left,
  agreed: readonly Going[],
): Promise<Kept[]> => {
  const { seen } = await seenByGit.begun(git, put, disk);
  const why = whyKept(agreed, put, seen);
  if (why !== undefined) return [{ folder: put, why, was }];
  const link = await gitRecord.link(put);
  if (link && !isThere(was)) notes.begin(was, link.own);
  const whyNow = clearFolder(put, disk);
  return whyNow === undefined ? [] : [{ folder: put, why: whyNow, was }];
};

const takeStanding = async (
  its: Looking,
  one: Standing,
  agreed: readonly Going[],
): Promise<Kept[]> => {
  const { folder, seen, ready } = await seenByGit.standing(its, one);
  const kept = (why: string, at = folder): Kept[] => [{ folder: at, why, was: folder }];
  // From here until it is out of the way nothing else happens in this program.
  const why = whyKept(agreed, folder, seen);
  if (why !== undefined) return kept(why);
  let taken: ReturnType<NonNullable<typeof ready>['take']> | undefined;
  try {
    taken = ready?.take();
  } catch (error) {
    return kept(`It could not be moved (${errorCode(error) ?? 'unknown error'}).`);
  }
  // What is left of it after a stop is looked at by git again, so git is told last.
  const whyNow = taken?.put === undefined ? undefined : clearFolder(taken.put, its.disk);
  if (whyNow !== undefined) return kept(whyNow, taken?.put);
  await taken?.forget();
  return [];
};

// Takes away all that the person has agreed to and that may go by a look right before. Gives the rest.
export const takeSeen = async (
  its: Looking,
  agreed: Pick<WorktreesLooked, 'going' | 'begun' | 'half'>,
): Promise<Kept[]> => {
  const { places } = its;
  const begun = await withEach(places.left(), (one) => takeBegun(its, one, agreed.begun));
  // git goes on to know those that stay.
  const lost = places.notes
    .all()
    .filter((was) => !places.isThere(was) && !begun.some((one) => one.was === was));
  const all = await places.all();
  // That also locks those that have no note yet, so each has one from here on, if git goes along.
  await worktreeLock.catchUp(its, { lost, standing: all.map(({ folder }) => folder) });
  // Each is looked at right before it goes, and not once all of them were.
  return [
    ...(await withEach(all, (one) => takeStanding(its, one, agreed.going))),
    ...begun,
    ...(await halfMade.take(its, agreed.half)),
  ];
};
