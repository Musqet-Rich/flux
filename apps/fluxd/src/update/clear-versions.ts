import { lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { releaseVersion } from '../release/release-version.ts';
import { discardFolder } from './discard-folder.ts';
import { usedVersions } from './used-versions.ts';

// As `mkdtemp` makes them for `download-release.ts` and `discard-folder.ts`.
const leftover = /^\.new-[A-Za-z0-9]{6}$/u;

const isFolder = (path: string): boolean => lstatSync(path).isDirectory();

// What cannot be taken away now is taken away the next time. No update fails because of it.
const attempt = (act: () => void): void => {
  try {
    act();
  } catch (error) {
    if (errorCode(error) === undefined) throw error;
  }
};

// For who has the lock: takes away what killed updates left, and the versions that nobody needs any more.
// Whatever has a name that fluxd does not give stays, and so does a version that a process still uses.
export const clearVersions = async (versions: string, keep: ReadonlySet<string>): Promise<void> => {
  const folders = readdirSync(versions).filter((name) => isFolder(join(versions, name)));
  for (const name of folders.filter((one) => leftover.test(one))) {
    attempt(() => {
      rmSync(join(versions, name), { recursive: true, force: true });
    });
  }
  const old = folders.filter((name) => releaseVersion.read(name) !== undefined && !keep.has(name));
  if (old.length === 0) return;
  const isUsed = await usedVersions(versions);
  for (const name of old.filter((one) => !isUsed(one))) {
    attempt(() => {
      discardFolder(versions, name);
    });
  }
};
