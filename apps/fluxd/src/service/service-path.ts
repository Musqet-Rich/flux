import { existsSync, realpathSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, sep } from 'node:path';

export interface ServicePath {
  readonly path: string;
  // What was left out of the PATH that was given, with the reason.
  readonly left: readonly { readonly folder: string; readonly why: string }[];
}

const realOf = (folder: string): string => {
  try {
    return realpathSync.native(folder);
  } catch {
    return folder;
  }
};

const repoOf = (folder: string): string | undefined => {
  if (existsSync(join(folder, '.git'))) return folder;
  return dirname(folder) === folder ? undefined : repoOf(dirname(folder));
};

// Homebrew is a repo of git itself, and so is what some tools put right into the home folder, such as
// `~/.nvm`. So may be the home folder, for somebody's settings. None of them is a project.
const ofTools = new Set(['/opt/homebrew', '/usr/local']);
const isProject = (repo: string, home: string): boolean =>
  !ofTools.has(repo) &&
  !`${home}${sep}`.startsWith(repo === sep ? sep : `${repo}${sep}`) &&
  !(dirname(repo) === home && basename(repo).startsWith('.'));

const whyNot = (folder: string, home: string): string | undefined => {
  if (!isAbsolute(folder)) return 'it depends on the folder one is in';
  const both = [folder, realOf(folder)];
  // There fnm has a folder for each terminal window, on Linux.
  if (both.some((one) => one.startsWith('/run/user/'))) return 'it goes when you log out';
  if (both.some((one) => one.split(sep).includes('node_modules'))) return 'it belongs to a project';
  const repos = both.map((one) => repoOf(one));
  const isInProject = repos.some((repo) => repo !== undefined && isProject(realOf(repo), home));
  return isInProject ? 'it is in a repo' : undefined;
};

// The PATH for the service, from that of the terminal in which it is installed. That can hold what only
// one project put there, and a service runs whatever comes first in it, for as long as it is installed.
export const servicePath = (given: string, home: string): ServicePath => {
  const folders = [...new Set(given.split(delimiter))];
  const judged = folders.map((folder) => ({ folder, why: whyNot(folder, realOf(home)) }));
  return {
    path: judged
      .filter(({ why }) => why === undefined)
      .map(({ folder }) => folder)
      .join(delimiter),
    left: judged.flatMap(({ folder, why }) => (why === undefined ? [] : [{ folder, why }])),
  };
};
