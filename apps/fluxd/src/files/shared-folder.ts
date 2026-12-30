import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { RepoError } from '../repos/repo-error.ts';

export interface SharedFolder {
  readonly path: string;
  // Makes it if somebody has deleted it. Throws a RepoError if something else is in its place.
  readonly ready: () => void;
  // For a file that is not whole yet, in there.
  readonly partPath: () => string;
}

// Hidden from the app, as each name with a dot in front is there.
const isPart = /^\.flux-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.part$/u;

const make = (path: string): void => {
  try {
    mkdirSync(path, { mode: 0o700 });
  } catch (error) {
    if (errorCode(error) !== 'EEXIST') throw error;
  }
  if (!lstatSync(path).isDirectory()) {
    throw new RepoError(
      'The shared files folder of this box is a link or no folder, so Flux does not use it.',
      'no_folder',
    );
  }
};

// What a fluxd that was ended in the middle of a copy has left. Nothing else is ever deleted here.
const clean = (path: string): void => {
  const parts = readdirSync(path, { withFileTypes: true });
  for (const one of parts)
    if (one.isFile() && isPart.test(one.name)) unlinkSync(join(path, one.name));
};

// The one folder with the files that agents give the person (3-security, 3.6). It is in the data
// folder, and all sessions of the box share it.
export const sharedFolder = (data: string): SharedFolder => {
  const path = join(data, 'files');
  const ready = (): void => {
    make(path);
  };
  try {
    ready();
    clean(path);
  } catch {
    // Nothing else of fluxd needs it. Whoever does is told then.
  }
  return { path, ready, partPath: () => join(path, `.flux-${randomUUID()}.part`) };
};
