import { renameSync } from 'node:fs';
import { realpath } from 'node:fs/promises';

import { filesInGit } from './files-in-git.ts';
import { gitRecord } from './git-record.ts';
import type { Git } from './open-git.ts';
import { unfinished } from './unfinished.ts';
import { whatWouldGo } from './what-would-go.ts';
import { type LockParts, worktreeLock } from './worktree-lock.ts';

export interface WorktreeToLeave {
  // As its agent knows the session.
  readonly session: string;
  // As its state names it.
  readonly folder: string;
  // The last commits of its pull requests that were merged.
  readonly merged: readonly string[];
  // It has to end with one of those. To be at a remote is not enough then: nobody pressed a button, and
  // an agent can name a pull request that is not of this work.
  readonly isMergedOnly?: boolean;
}

export interface Taken {
  // Puts it back where it was.
  readonly back: () => void;
  // Has git forget it, so that its branch is free for the next one. Never rejects.
  readonly forget: () => Promise<void>;
  // Deletes it. Never rejects: what is left of it is deleted by a later fluxd.
  readonly clear: () => Promise<void>;
}

// What stands in the way, as a sentence for the person, or how it is taken away.
export type Leaving =
  | { readonly why: string }
  | {
      // What goes with it and is not in git. A folder has a slash at its end.
      readonly ignored: readonly string[];
      // Takes the folder away in one go: nothing else happens in fluxd between the call and its end.
      readonly take: () => Taken;
    };

const notOurs = 'It is no worktree that Flux made for this session, so it stays.';

interface Place {
  // Where git keeps all of the repo, and what of it is about this worktree alone.
  readonly common: string;
  readonly own: string;
}

// Nothing if this is not a worktree beside the main checkout.
const placeOf = async (git: Git, folder: string): Promise<Place | undefined> => {
  const asked = ['--show-toplevel', '--git-dir', '--git-common-dir'];
  const { how, output } = await git.run(folder, ['rev-parse', '--path-format=absolute', ...asked]);
  const [top, own = '', common = '', ...more] = output.trimEnd().split('\n');
  const isWhole = how === 'done' && more.length === 0 && own !== '' && common !== '';
  return isWhole && top === (await realpath(folder)) && own !== common
    ? { own, common }
    : undefined;
};

const putBack = (put: string, was: string): void => {
  try {
    renameSync(put, was);
  } catch {
    // It stays where it is, and the next fluxd tries again.
  }
};

export const leaveWorktree = {
  // Whether the worktree of a session may go. Changes nothing. Rejects with RepoError if that cannot
  // be said.
  look: async (
    its: LockParts,
    { session, folder, ...asked }: WorktreeToLeave,
  ): Promise<Leaving> => {
    const { git, places } = its;
    const standing = await places.standing(folder, session);
    const nothing = Promise.resolve();
    if (standing === 'gone') {
      const none: Taken = {
        back: () => {},
        forget: () => worktreeLock.forgetLost(its, folder),
        clear: () => nothing,
      };
      return { ignored: [], take: () => none };
    }
    const place = standing === 'ours' ? await placeOf(git, folder) : undefined;
    if (!place) return { why: notOurs };
    const { own } = place;
    const found = await whatWouldGo(git, { folder, own, ...asked });
    if ('why' in found) return found;
    return {
      ignored: found.ignored,
      take: () => {
        const put = places.putAside(folder);
        return {
          back: () => {
            renameSync(put, folder);
          },
          forget: () => worktreeLock.forget(its, own, folder),
          clear: () => places.clear(put).catch(() => {}),
        };
      },
    };
  },

  forgetLost: worktreeLock.forgetLost,

  // Whether all that is in it has a commit, but for what git ignores. So has one that is gone. Rejects
  // with RepoError if git cannot say.
  isClean: async (
    { git, places }: Pick<LockParts, 'git' | 'places'>,
    folder: string,
  ): Promise<boolean> => places.isGone(folder) || (await filesInGit(git, folder)).isClean,

  // Finishes what a fluxd that is gone had begun. One that the log still names is put back, as nobody
  // was told yet that it is gone: that is done once this returns. The rest takes a while, as a repo may be
  // on a drive that gives no answer. Never rejects because of a folder.
  finish: async (its: LockParts, isNamed: (folder: string) => boolean): Promise<void> => {
    const { places } = its;
    const { back = [], gone = [] } = Object.groupBy(places.left(), ({ was }) =>
      !places.isThere(was) && isNamed(was) ? 'back' : 'gone',
    );
    for (const { put, was } of back) putBack(put, was);
    const half = places.unfinished();
    // What cannot be done now is tried again by the next fluxd.
    const clearing = await Promise.allSettled(
      gone.map(async ({ put, was }) => {
        const link = await gitRecord.link(put);
        // Once that is noted, git can be told without the folder.
        if (link && !places.isThere(was)) places.notes.begin(was, link.own);
        return () => places.clear(put);
      }),
    );
    // One that the log names and that was deleted by hand may still be put back by hand. It is forgotten
    // once its session needs another one or is done with it.
    const lost = places.notes.all().filter((was) => !places.isThere(was) && !isNamed(was));
    const standing = (await places.all()).map(({ folder }) => folder);
    await Promise.allSettled([
      ...clearing.map((one) => (one.status === 'fulfilled' ? one.value() : undefined)),
      ...half.map((folder) => unfinished.clear(its, folder)),
      worktreeLock.catchUp(its, { lost, standing }),
    ]);
  },
};
