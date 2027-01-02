import type { OwnWorktrees } from '../repos/own-worktrees.ts';
import { worktreeLock } from '../repos/worktree-lock.ts';
import { clearFolder } from './clear-folder.ts';
import { diskIn } from './disk-in.ts';
import type { Looking, SeenAt } from './seen-by-git.ts';
import { takeEmpty } from './take-empty.ts';
import { withEach } from './with-each.ts';

const notTold = 'Its repo gives no answer, so git cannot be told that it goes.';

// Those that a fluxd was making when it ended. It makes no link, so one with such a name is somebody's.
const all = ({ unfinished }: OwnWorktrees): string[] =>
  unfinished().filter((folder) => takeEmpty.namesIn(folder) !== undefined);

// No agent has ever worked in one, so there is nothing in it to ask git about. But a disk can be mounted there.
const look = async (its: Looking, folder: string): Promise<SeenAt> => {
  const isAnswered = await worktreeLock.isAnswered(its, folder);
  const why = diskIn.look(folder) ?? (isAnswered ? undefined : notTold);
  return { folder, seen: why === undefined ? { ignored: [], mark: '' } : { why } };
};

const takeOne = async (
  its: Looking,
  folder: string,
  agreed: readonly string[],
): Promise<string | undefined> => {
  if (!agreed.includes(folder)) return 'It was not among those that you said yes to.';
  const { seen } = await look(its, folder);
  if ('why' in seen) return seen.why;
  // git first: once the folder is gone, nothing says which repo it was of.
  if (!(await worktreeLock.forgetMaking(its, folder))) return notTold;
  return clearFolder(folder, its.disk);
};

// Takes away those that the person has agreed to. Gives the rest.
const take = (
  its: Looking,
  agreed: readonly string[],
): Promise<{ folder: string; why: string; was: string }[]> =>
  withEach(all(its.places), async (folder) => {
    const why = await takeOne(its, folder, agreed);
    return why === undefined ? [] : [{ folder, why, was: folder }];
  });

export const halfMade = { all, look, take } as const;
