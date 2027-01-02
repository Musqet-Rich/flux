import type { BoxRepo, Repo } from '@flux/protocol';

import { type Changes, openChanges } from '../changes/open-changes.ts';
import { type Files, openFiles } from '../files/open-files.ts';
import { checkStart } from './check-start.ts';
import { type GitOptions, openGit } from './open-git.ts';
import { inTurn } from './in-turn.ts';
import { KnownRepos } from './known-repos.ts';
import { type Leaving, leaveWorktree, type WorktreeToLeave } from './leave-worktree.ts';
import { makeWorktree } from './make-worktree.ts';
import { ownWorktrees, type Standing } from './own-worktrees.ts';

export interface ReposOptions extends GitOptions {
  // The data folder, in which the worktrees are.
  readonly folder: string;
  readonly box: string;
  // The folder that holds the repos.
  readonly reposFolder: string;
  readonly home: string;
  // For what a remote is asked, in milliseconds. Only tests say something else.
  readonly fetchWithin?: number;
  // The clock by which a search for repos takes too long. The same.
  readonly now?: () => number;
}

export interface WorktreeWanted {
  // As its agent knows the session.
  readonly session: string;
  readonly term: number;
  readonly repo: Repo;
  readonly branch: string | undefined;
  // For the environment of all that is started for it, so that it is found again after a crash.
  readonly mark: Readonly<Record<string, string>>;
}

export interface WorktreeMade {
  readonly folder: string;
  readonly repo: Repo;
  readonly branch: string;
  readonly text: string;
}

export interface Repos {
  // Never rejects.
  readonly list: () => Promise<{ repos: BoxRepo[]; cut?: boolean }>;
  // Whether a worktree could be had of this now. Rejects with RepoError if not, and changes nothing.
  readonly check: (wanted: Pick<WorktreeWanted, 'repo' | 'branch' | 'mark'>) => Promise<void>;
  // Clones the repo first if this box lacks it. Rejects with RepoError.
  readonly worktree: (wanted: WorktreeWanted) => Promise<WorktreeMade>;
  // What has changed in the folder of a session, and what is in it at all.
  readonly changes: Changes['list'];
  readonly change: Changes['file'];
  readonly files: Files;
  // Whether the worktree of a session may be removed, and how. Changes nothing by itself. Rejects with
  // RepoError if git cannot say.
  readonly leaving: (wanted: WorktreeToLeave) => Promise<Leaving>;
  // Whether all that is in this worktree has a commit, but for what git ignores. So has one that is gone.
  // Rejects with RepoError if git cannot say.
  readonly isClean: (folder: string) => Promise<boolean>;
  // The worktrees of this box, whoever they were made for. Never rejects.
  readonly standing: () => Promise<Standing[]>;
  // Whether nothing is at this place any more.
  readonly isGone: (folder: string) => boolean;
  // Has git forget the worktree that was at this place, if somebody has deleted it by hand. Never rejects.
  readonly forget: (folder: string) => Promise<void>;
  // To be called once, before any session runs. Finishes removals that a fluxd that is gone had begun, and
  // locks the worktrees that are not.
  // `isNamed`: whether a session still has this folder. Those are back in their place once this returns.
  // It resolves when the others are deleted, and never rejects.
  readonly finish: (isNamed: (folder: string) => boolean) => Promise<void>;
  // Ends all that is under way.
  readonly close: () => void;
}

// An agent waits for it in the middle of its turn.
const checkWithin = 10_000;

// The repos of this box: which there are, a clone of one it lacks, and worktrees of them.
export const openRepos = (options: ReposOptions): Repos => {
  const { folder: data, box, reposFolder: top, home, fetchWithin, now } = options;
  const git = openGit(options);
  const known = new KnownRepos(git, { top, home, box, ...(now && { now }) });
  const turns = inTurn();
  const places = ownWorktrees(data);
  const at: Parameters<typeof openFiles>[1] = (folder) => ({
    ...places.at(folder),
    data,
    home,
    top,
  });
  const changes = openChanges(git, at);
  const its = { git, places, inTurn: turns };
  return {
    list: () => known.list(),
    check: (wanted) =>
      checkStart(git, { known, top }, { ...wanted, within: fetchWithin ?? checkWithin }),
    worktree: async ({ session, term, repo, branch, mark }) => {
      const about = await (typeof repo.remote === 'string'
        ? known.named(repo.remote, mark)
        : known.in(repo.folder ?? ''));
      const made = await makeWorktree(its, {
        path: places.pathOf(session, term),
        repo: about,
        branch,
        tag: session.slice(0, 8),
        mark,
        ...(fetchWithin !== undefined && { fetchWithin }),
      });
      return { ...made, repo: known.nameOf(made.repo) };
    },
    changes: changes.list,
    change: changes.file,
    files: openFiles(git, at, data),
    leaving: (wanted) => leaveWorktree.look(its, wanted),
    isClean: (folder) => leaveWorktree.isClean(its, folder),
    standing: () => places.all(),
    isGone: (folder) => places.isGone(folder),
    forget: (folder) => leaveWorktree.forgetLost(its, folder),
    finish: (isNamed) => leaveWorktree.finish(its, isNamed),
    close: () => {
      known.close();
      git.close();
    },
  };
};
