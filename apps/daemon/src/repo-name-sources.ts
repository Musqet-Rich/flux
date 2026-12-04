import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { HandlerContext } from './handler-context.ts';
import type { RepoNameSources } from './resolve-repo-name.ts';

// The box side of resolve-repo-name.ts: the `.git` check, the scan of a directory for the
// repositories under it, and the repositories the box already knows.

// A repository is a directory with a `.git` entry, as `repos.list` decides (create-git-service.ts).
const isRepo = async (path: string): Promise<boolean> =>
  (await stat(join(path, '.git')).catch(() => null)) !== null;

const isDir = async (path: string): Promise<boolean> =>
  (await stat(path).catch(() => null))?.isDirectory() === true;

// How far below a directory its repositories are looked for (`musqet/mob/musqet-build` is two).
// Bounded, so a symlink loop or a huge tree cannot stall an open.
const scanDepth = 3;

// The repositories under `dir`, not descending into one once found, nor into hidden directories
// or `node_modules`. A symlinked directory is followed, as `repos.list` follows it.
const scan = async (dir: string, depth: number): Promise<string[]> => {
  if (depth === 0) return [];
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const dirs = entries
    .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith('.'))
    .filter((e) => e.name !== 'node_modules')
    .map((e) => join(dir, e.name));
  const found = await Promise.all(
    dirs.map(async (path) => {
      if (await isRepo(path)) return [path];
      return (await isDir(path)) ? scan(path, depth - 1) : [];
    }),
  );
  return found.flat();
};

// The repositories a manager may name: the top level of `reposDir` (what `repos.list` shows the
// operator, without the git call per repository for its branches) and every session's own,
// archived ones included.
export const repoNameSources = (ctx: HandlerContext): RepoNameSources => {
  const { reposDir } = ctx.settings.get();
  return {
    reposDir,
    isRepo,
    reposIn: async (dir) => ((await isDir(dir)) ? scan(dir, scanDepth) : null),
    known: async () => [
      ...(await scan(reposDir, 1)),
      ...ctx.sessions.list().map((session) => session.repo),
    ],
  };
};
