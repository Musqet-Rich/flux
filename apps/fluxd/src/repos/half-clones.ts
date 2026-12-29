import type { Dirent } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const remove = (path: string): Promise<void> =>
  rm(path, { recursive: true, force: true, maxRetries: 3 });

// Hidden, so that a half clone is never found as a repo. With the box in it, so that no other fluxd
// takes a clone that this one is making for a leftover.
const beginning = (box: string): string => `.fluxd-clone-${box}-`;

const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u;

// What a fluxd that is gone had not finished: only a folder whose name is in every letter one that
// this box gives.
const clear = async (top: string, box: string): Promise<void> => {
  const start = beginning(box);
  const all = await readdir(top, { withFileTypes: true }).catch((): Dirent[] => []);
  const left = all.filter(
    (one) =>
      one.isDirectory() && one.name.startsWith(start) && uuid.test(one.name.slice(start.length)),
  );
  await Promise.allSettled(left.map(({ name }) => remove(join(top, name))));
};

// A clone while it is being made: a folder beside the repos.
export const halfClones = { beginning, remove, clear };
