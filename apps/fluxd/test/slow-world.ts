import { mkdirSync, realpathSync } from 'node:fs';
import { join, relative } from 'node:path';

import { findRepos, type FindReposOptions, type FoundRepos } from '../src/repos/find-repos.ts';
import { slowDisk, type SlowDisk } from './slow-disk.ts';
import { tempFolder } from './temp-folder.ts';

export interface SlowWorld {
  readonly disk: SlowDisk;
  readonly top: string;
  readonly at: (name: string) => string;
  readonly find: (more?: Partial<FindReposOptions>) => Promise<FoundRepos>;
  readonly named: (found: FoundRepos) => string[];
}

// A top with these repos, on a disk that a test can hold up.
export const slowWorld = async (...names: string[]): Promise<SlowWorld> => {
  const top = realpathSync(await tempFolder());
  for (const name of names) mkdirSync(join(top, name, '.git'), { recursive: true });
  const disk = slowDisk();
  return {
    disk,
    top,
    at: (name) => join(top, name),
    find: (more) => findRepos({ top, home: '/home', looks: disk.looks, ...more }),
    named: ({ folders }) => folders.map((folder) => relative(top, folder)),
  };
};
