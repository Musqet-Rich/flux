import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { inBatches } from './in-batches.ts';
import { RepoError } from './repo-error.ts';

export interface Inside {
  // Each with a working folder, and those that lie in another one too.
  readonly repos: readonly string[];
  // One that is only a store of commits, as `git clone --bare` makes it.
  readonly hasBare: boolean;
}

const atOnce = 16;
const bareHas = ['HEAD', 'objects', 'refs'];

// The repos somewhere in this folder, also in what git ignores: it says nothing of those. No link is
// followed, as what it leads to is not removed. Rejects if some folder cannot be read, or if it takes
// longer than until this time.
export const reposInside = async (folder: string, until: number): Promise<Inside> => {
  const repos: string[] = [];
  let hasBare = false;
  const look = async (at: string): Promise<string[]> => {
    if (Date.now() > until) throw new RepoError('It holds so much that looking took too long.');
    const all: Dirent[] = await readdir(at, { withFileTypes: true });
    const names = new Set(all.map(({ name }) => name));
    if (at !== folder && names.has('.git')) repos.push(at);
    hasBare ||= bareHas.every((name) => names.has(name));
    return all
      .filter((one) => one.isDirectory() && one.name !== '.git')
      .map(({ name }) => join(at, name));
  };
  const level = async (folders: readonly string[]): Promise<void> => {
    if (folders.length === 0) return;
    await level((await inBatches(folders, atOnce, look)).flat());
  };
  await level([folder]);
  return { repos: repos.toSorted((a, b) => a.localeCompare(b, 'en')), hasBare };
};
