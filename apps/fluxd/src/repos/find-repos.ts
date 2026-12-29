import type { Dirent } from 'node:fs';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { ReposTop } from './is-looked-into.ts';
import { isLookedInto } from './is-looked-into.ts';

export interface FindReposOptions extends ReposTop {
  readonly now?: () => number;
  // Looks until it has seen all, however long that takes.
  readonly isWhole?: boolean;
  readonly signal?: AbortSignal;
}

export interface FoundRepos {
  // Their main checkouts, the nearest first.
  readonly folders: readonly string[];
  // It took too long or was told to end, so there may be more.
  readonly isCut: boolean;
}

// So far below the top, as in `code/team/kind/web`.
const deepest = 4;
const mostFolders = 20_000;
const longest = 5000;

// Where `.git` is a file, the repo itself is elsewhere: that of a worktree or a submodule belongs to
// another checkout.
const isOwnRepo = async (folder: string, git: Dirent): Promise<boolean> => {
  if (git.isDirectory()) return true;
  if (!git.isFile()) return false;
  const text = await readFile(join(folder, '.git'), 'utf8').catch(() => '');
  const named = /^gitdir: (?<folder>.+)$/mu.exec(text)?.groups?.['folder'];
  if (named === undefined || /[/\\]modules[/\\]/u.test(named)) return false;
  const shared = join(resolve(folder, named), 'commondir');
  return (await stat(shared).catch(() => null)) === null;
};

// Folders that lead elsewhere are followed only right below a folder that somebody chose for repos:
// further down they could go round in a circle, and in a home folder lead to a private one.
const below = async (
  folder: string,
  entries: readonly Dirent[],
  options: FindReposOptions,
  isTop: boolean,
): Promise<string[]> => {
  const isHome = resolve(options.top) === resolve(options.home);
  const named = entries.filter(({ name }) => isLookedInto(name, isTop ? options : undefined));
  const real = named.filter((one) => one.isDirectory()).map(({ name }) => join(folder, name));
  if (!isTop || isHome) return real;
  const links = named.filter((one) => one.isSymbolicLink()).map(({ name }) => join(folder, name));
  const led = await Promise.all(
    links.map(async (link) => {
      try {
        const path = await realpath(link);
        return (await stat(path)).isDirectory() ? [path] : [];
      } catch {
        return [];
      }
    }),
  );
  return [...real, ...led.flat()];
};

// The repos in this folder and a few levels below it. It only looks, and runs nothing. What cannot be
// read is passed over. The top itself is none, as somebody may keep a home folder in git.
export const findRepos = async (options: FindReposOptions): Promise<FoundRepos> => {
  const { now = Date.now, isWhole = false, signal } = options;
  const until = isWhole ? Infinity : now() + longest;
  const most = isWhole ? Infinity : mostFolders;
  let looked = 0;
  let isCut = false;
  const look = async (
    folder: string,
    isTop: boolean,
  ): Promise<{ isRepo: boolean; more: string[] }> => {
    looked += 1;
    if (looked > most || now() > until || signal?.aborted === true) {
      isCut = true;
      return { isRepo: false, more: [] };
    }
    const entries = await readdir(folder, { withFileTypes: true }).catch((): Dirent[] => []);
    const git = entries.find(({ name }) => name === '.git');
    if (!isTop && git !== undefined && (await isOwnRepo(folder, git))) {
      return { isRepo: true, more: [] };
    }
    // In a worktree there is nothing to find either.
    return {
      isRepo: false,
      more: !isTop && git ? [] : await below(folder, entries, options, isTop),
    };
  };
  const level = async (folders: readonly string[], depth: number): Promise<string[]> => {
    if (folders.length === 0) return [];
    const seen = await Promise.all(folders.map((folder) => look(folder, depth === 0)));
    const repos = folders.filter((_, at) => seen[at]?.isRepo === true).toSorted();
    const more = depth === deepest ? [] : [...new Set(seen.flatMap((one) => one.more))];
    return [...repos, ...(await level(more, depth + 1))];
  };
  const top = await realpath(options.top).catch(() => options.top);
  const folders = await level([top], 0);
  return { folders: [...new Set(folders)], isCut };
};
