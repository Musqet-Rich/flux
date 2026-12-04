import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { HandlerContext } from './handler-context.ts';
import type { RepoNameSources } from './resolve-repo-name.ts';

// The box side of resolve-repo-name.ts: the repository check, the scan of a directory for the
// repositories under it, and the repositories the box already knows.

const exists = async (path: string): Promise<boolean> =>
  (await stat(path).catch(() => null)) !== null;

const isDir = async (path: string): Promise<boolean> =>
  (await stat(path).catch(() => null))?.isDirectory() === true;

// A working tree with a `.git` entry, as `repos.list` decides (create-git-service.ts): what the
// scans list as candidates.
const hasGit = (path: string): Promise<boolean> => exists(join(path, '.git'));

// A path given outright may also be a bare repository (`HEAD` and `objects/`), which it could
// always name and `git worktree add` takes; the scans do not list those, as `repos.list` does not.
const isRepo = async (path: string): Promise<boolean> =>
  (await hasGit(path)) ||
  ((await exists(join(path, 'HEAD'))) && (await isDir(join(path, 'objects'))));

// How far below a named directory its repositories are looked for (`musqet/mob/musqet-build` is
// two levels down).
const scanDepth = 3;

// The directories directly in `dir`. The top of `reposDir` is read as `repos.list` reads it,
// symlinks followed; below that a symlink is not followed (it could lead anywhere, or loop) and
// hidden directories and `node_modules` are skipped.
const childDirs = async (dir: string, top: boolean): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory() || (top && e.isSymbolicLink()))
    .filter((e) => top || (!e.name.startsWith('.') && e.name !== 'node_modules'))
    .map((e) => join(dir, e.name));
};

// The repositories under `dir`, not descending into one once found.
const scan = async (dir: string, depth: number): Promise<string[]> => {
  const found = await Promise.all(
    (await childDirs(dir, false)).map(async (path) => {
      if (await hasGit(path)) return [path];
      return depth > 1 ? scan(path, depth - 1) : [];
    }),
  );
  return found.flat();
};

// The repositories at the top of `reposDir` (what `repos.list` shows, without its git call per
// repository for the branches).
const topLevel = async (reposDir: string): Promise<string[]> => {
  const dirs = await childDirs(reposDir, true);
  const kept = await Promise.all(dirs.map(async (path) => (await isDir(path)) && hasGit(path)));
  return dirs.filter((_, i) => kept[i] === true);
};

// The repositories a manager may name: the top of `reposDir` and every session's own, archived
// ones included.
export const repoNameSources = (ctx: HandlerContext): RepoNameSources => {
  const { reposDir } = ctx.settings.get();
  return {
    reposDir,
    isRepo,
    reposIn: async (dir) => ((await isDir(dir)) ? scan(dir, scanDepth) : null),
    known: async () => [
      ...(await topLevel(reposDir)),
      ...ctx.sessions.list().map((session) => session.repo),
    ],
  };
};
