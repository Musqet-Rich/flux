import type { BoxRepo, Repo } from '@flux/protocol';

import type { AboutRepo } from './about-repo.ts';

const of = (box: string, { folder, remote }: Pick<AboutRepo, 'folder' | 'remote'>): Repo =>
  remote ? { remote: remote.name, box: null, folder: null } : { box, folder, remote: null };

// Of two clones of one repo the first is enough.
const once = (repos: readonly AboutRepo[]): AboutRepo[] => {
  const names = repos.map(({ folder, remote }) => remote?.name.toLowerCase() ?? folder);
  return repos.filter((_, at) => names.indexOf(names[at] ?? '') === at);
};

const list = (box: string, repos: readonly AboutRepo[]): BoxRepo[] =>
  once(repos).map((one) => ({
    repo: of(box, one),
    folder: one.folder,
    branch: one.branch ?? null,
  }));

// How the repos of this box are named to others.
export const namedRepo = { of, list };
