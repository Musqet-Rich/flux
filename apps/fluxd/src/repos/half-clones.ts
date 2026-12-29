import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const remove = (path: string): Promise<void> =>
  rm(path, { recursive: true, force: true, maxRetries: 3 });

// Hidden, so that a half clone is never found as a repo. With the box in it, so that no other fluxd
// takes a clone that this one is making for a leftover.
const beginning = (box: string): string => `.fluxd-clone-${box}-`;

// What a fluxd that is gone had not finished.
const clear = async (top: string, box: string): Promise<void> => {
  const names = await readdir(top).catch((): string[] => []);
  const left = names.filter((name) => name.startsWith(beginning(box)));
  await Promise.allSettled(left.map((name) => remove(join(top, name))));
};

// A clone while it is being made: a folder beside the repos.
export const halfClones = { beginning, remove, clear };
