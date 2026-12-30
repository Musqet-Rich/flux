import type { BoxRepo, Repo } from '@flux/protocol';
import { join, sep } from 'node:path';

import { type Changes, openChanges } from '../changes/open-changes.ts';
import { type Files, openFiles } from '../files/open-files.ts';
import type { AboutRepo } from './about-repo.ts';
import { checkStart } from './check-start.ts';
import { type GitOptions, openGit } from './open-git.ts';
import { inTurn } from './in-turn.ts';
import { KnownRepos } from './known-repos.ts';
import { makeWorktree } from './make-worktree.ts';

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
  // Ends all that is under way.
  readonly close: () => void;
}

// An agent waits for it in the middle of its turn.
const checkWithin = 10_000;

const nameOf = (box: string, { folder, remote }: Pick<AboutRepo, 'folder' | 'remote'>): Repo =>
  remote ? { remote: remote.name, box: null, folder: null } : { box, folder, remote: null };

// Of two clones of one repo the first is enough.
const once = (repos: readonly AboutRepo[]): AboutRepo[] => {
  const names = repos.map(({ folder, remote }) => remote?.name.toLowerCase() ?? folder);
  return repos.filter((_, at) => names.indexOf(names[at] ?? '') === at);
};

// The repos of this box: which there are, a clone of one it lacks, and worktrees of them.
export const openRepos = (options: ReposOptions): Repos => {
  const { folder: data, box, reposFolder: top, home, fetchWithin, now } = options;
  const git = openGit(options);
  const known = new KnownRepos(git, { top, home, box, ...(now && { now }) });
  const turns = inTurn();
  const worktrees = join(data, 'worktrees');
  const at: Parameters<typeof openFiles>[1] = (folder) => ({
    folder,
    data,
    home,
    top,
    isOwn: folder.startsWith(worktrees + sep),
  });
  const changes = openChanges(git, at);
  return {
    list: async () => {
      const { repos, isCut } = await known.all();
      const listed = once(repos).map((one) => ({
        repo: nameOf(box, one),
        folder: one.folder,
        branch: one.branch ?? null,
      }));
      return { repos: listed, ...(isCut && { cut: true }) };
    },
    check: (wanted) =>
      checkStart(git, { known, top }, { ...wanted, within: fetchWithin ?? checkWithin }),
    worktree: async ({ session, term, repo, branch, mark }) => {
      const about = await (typeof repo.remote === 'string'
        ? known.named(repo.remote, mark)
        : known.in(repo.folder ?? ''));
      const made = await makeWorktree(git, {
        path: join(worktrees, `${session}-${String(term)}`),
        repo: about,
        branch,
        tag: session.slice(0, 8),
        mark,
        inTurn: turns,
        ...(fetchWithin !== undefined && { fetchWithin }),
      });
      return { ...made, repo: nameOf(box, made.repo) };
    },
    changes: changes.list,
    change: changes.file,
    files: openFiles(git, at),
    close: () => {
      known.close();
      git.close();
    },
  };
};
