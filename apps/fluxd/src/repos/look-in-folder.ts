import type { Dirent } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import { isLookedInto } from './is-looked-into.ts';
import { isMacHome, type ReposTop } from './is-mac-home.ts';
import { isPrivateOnMac } from './is-private-on-mac.ts';

// What is asked of the disk. Each of them can take for ever, as on a drive of a network that is away.
export interface DiskReads {
  readonly readdir: (folder: string, how: { withFileTypes: true }) => Promise<Dirent[]>;
  readonly readFile: (file: string, how: 'utf8') => Promise<string>;
  readonly realpath: (path: string) => Promise<string>;
  readonly stat: (path: string) => Promise<{ isDirectory: () => boolean }>;
  readonly lstat: (path: string) => Promise<{ dev: number; isDirectory: () => boolean }>;
}

// The home folder of a Mac, which nothing is asked outside of, nor of another drive in it.
export interface MacHome {
  readonly path: string;
  readonly dev: number;
}

export interface ToLookIn {
  readonly path: string;
  readonly is: 'top' | 'link' | 'folder';
  readonly within?: MacHome | undefined;
}

// Nothing in it depends on the way that led there, as another search may have come by another one.
export interface Seen {
  readonly isRepo: boolean;
  // Where to look next, by their paths: what is in a folder, or what a link leads to.
  readonly folders: readonly string[];
  readonly links: readonly string[];
  readonly within?: MacHome | undefined;
}

const nothing: Seen = { isRepo: false, folders: [], links: [] };

// That it cannot be told is as if it were on a drive of its own.
const readOf = async (
  disk: DiskReads,
  path: string,
): Promise<{ dev: number; isDirectory: boolean }> => {
  try {
    const one = await disk.lstat(path);
    return { dev: one.dev, isDirectory: one.isDirectory() };
  } catch {
    return { dev: Number.NaN, isDirectory: false };
  }
};

// Whether this is on the drive of the home folder, in none of its private folders, and no link is on the
// way: each folder is looked at only once the one that it is in is known to be.
const isWithin = async (
  disk: DiskReads,
  home: MacHome,
  path: string,
  options: ReposTop,
): Promise<boolean> => {
  const way = relative(home.path, path).split(sep);
  const [first = ''] = way;
  if (first === '..' || first === '' || isPrivateOnMac(first, options)) return false;
  const goDown = async (folder: string, [name, ...rest]: readonly string[]): Promise<boolean> => {
    if (name === undefined) return true;
    const next = join(folder, name);
    const { dev, isDirectory } = await readOf(disk, next);
    return dev === home.dev && isDirectory && goDown(next, rest);
  };
  return goDown(home.path, way);
};

// Where `.git` is a file, the repo itself is elsewhere: that of a worktree or a submodule belongs to
// another checkout.
const isOwnRepo = async (
  disk: DiskReads,
  { path: folder, within }: ToLookIn,
  git: Dirent,
  options: ReposTop,
): Promise<boolean> => {
  if (git.isDirectory()) return true;
  if (!git.isFile()) return false;
  const text = await disk.readFile(join(folder, '.git'), 'utf8').catch(() => '');
  const named = /^gitdir: (?<folder>.+)$/mu.exec(text)?.groups?.['folder'];
  if (named === undefined || /[/\\]modules[/\\]/u.test(named)) return false;
  const repo = resolve(folder, named);
  if (within !== undefined && !(await isWithin(disk, within, repo, options))) return false;
  return (await disk.lstat(join(repo, 'commondir')).catch(() => null)) === null;
};

// In the home of a Mac, what is on another drive is passed over: the Mac may ask the person about it, and
// until there is an answer a read of it does not end. If the drive cannot be told it is like no other.
const homeOf = async (disk: DiskReads, path: string): Promise<MacHome> => ({
  path,
  dev: (await readOf(disk, path)).dev,
});

// Folders that lead elsewhere are followed only right below a folder that somebody chose for repos:
// further down they could go round in a circle, and in a home folder lead to a private one.
const inTop = async (disk: DiskReads, options: ReposTop): Promise<Seen> => {
  const top = await disk.realpath(options.top).catch(() => options.top);
  const within = isMacHome(options) ? await homeOf(disk, top) : undefined;
  const isHome = resolve(options.top) === resolve(options.home);
  const entries = await disk.readdir(top, { withFileTypes: true });
  const named = entries.filter(({ name }) => isLookedInto(name, options));
  const pathsOf = (some: readonly Dirent[]): string[] => some.map(({ name }) => join(top, name));
  return {
    isRepo: false,
    folders: pathsOf(named.filter((one) => one.isDirectory())),
    links: isHome ? [] : pathsOf(named.filter((one) => one.isSymbolicLink())),
    within,
  };
};

const inLink = async (disk: DiskReads, link: string): Promise<Seen> => {
  const path = await disk.realpath(link);
  return (await disk.stat(path)).isDirectory() ? { ...nothing, folders: [path] } : nothing;
};

const inFolder = async (disk: DiskReads, place: ToLookIn, options: ReposTop): Promise<Seen> => {
  const { path: folder, within } = place;
  if (within !== undefined && (await disk.lstat(folder)).dev !== within.dev) return nothing;
  const entries = await disk.readdir(folder, { withFileTypes: true });
  const git = entries.find(({ name }) => name === '.git');
  // In a worktree there is nothing to find either.
  if (git) return { ...nothing, isRepo: await isOwnRepo(disk, place, git, options) };
  const folders = entries
    .filter((one) => one.isDirectory() && isLookedInto(one.name))
    .map(({ name }) => join(folder, name));
  return { ...nothing, folders };
};

// Looks in one place, with one read after the other. What cannot be read has nothing in it.
export const lookInFolder = async (
  disk: DiskReads,
  place: ToLookIn,
  options: ReposTop,
): Promise<Seen> => {
  try {
    if (place.is === 'top') return await inTop(disk, options);
    return await (place.is === 'link' ? inLink(disk, place.path) : inFolder(disk, place, options));
  } catch {
    return nothing;
  }
};
