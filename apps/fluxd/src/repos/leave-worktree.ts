import { renameSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { dirname } from 'node:path';

import { filesInGit } from './files-in-git.ts';
import type { InTurn } from './in-turn.ts';
import type { Git } from './open-git.ts';
import type { OwnWorktrees } from './own-worktrees.ts';
import { whatWouldGo } from './what-would-go.ts';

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

interface LeaveParts {
  readonly git: Git;
  readonly places: OwnWorktrees;
  readonly inTurn: InTurn;
}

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

// Its folder is not there by then, so git asks nothing and is not forced. If another one was made there
// meanwhile, git knows that one under this name, and it stays.
const forget = async (
  { git, places, inTurn }: LeaveParts,
  common: string,
  folder: string,
): Promise<void> => {
  await inTurn(dirname(common), async () => {
    if (!places.isThere(folder)) await git.run(common, ['worktree', 'remove', '--', folder]);
  });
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
    its: LeaveParts,
    { session, folder, ...asked }: WorktreeToLeave,
  ): Promise<Leaving> => {
    const { git, places } = its;
    const standing = await places.standing(folder, session);
    const nothing = Promise.resolve();
    if (standing === 'gone') {
      const none: Taken = { back: () => {}, forget: () => nothing, clear: () => nothing };
      return { ignored: [], take: () => none };
    }
    const place = standing === 'ours' ? await placeOf(git, folder) : undefined;
    if (!place) return { why: notOurs };
    const { own, common } = place;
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
          forget: () => forget(its, common, folder),
          clear: () => places.clear(put).catch(() => {}),
        };
      },
    };
  },

  // Whether all that is in it has a commit, but for what git ignores. So has one that is gone. Rejects
  // with RepoError if git cannot say.
  isClean: async (
    { git, places }: Pick<LeaveParts, 'git' | 'places'>,
    folder: string,
  ): Promise<boolean> => places.isGone(folder) || (await filesInGit(git, folder)).isClean,

  // Finishes what a fluxd that is gone had begun. One that the log still names is put back, as nobody
  // was told yet that it is gone: that is done once this returns. The rest takes a while. Never
  // rejects.
  finish: async (its: LeaveParts, isNamed: (folder: string) => boolean): Promise<void> => {
    const { git, places } = its;
    const { back = [], gone = [] } = Object.groupBy(places.left(), ({ was }) =>
      !places.isThere(was) && isNamed(was) ? 'back' : 'gone',
    );
    for (const { put, was } of back) putBack(put, was);
    const one = async ({ put, was }: { put: string; was: string }): Promise<void> => {
      const place = await placeOf(git, put);
      if (place) await forget(its, place.common, was);
      await places.clear(put);
    };
    // What cannot be done now is tried again by the next fluxd.
    await Promise.allSettled(gone.map((left) => one(left)));
  },
};
