import { randomUUID } from 'node:crypto';
import { lstat, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { errorCode } from '../error-code.ts';
import type { FindReposOptions } from './find-repos.ts';
import { halfClones } from './half-clones.ts';
import { isLookedInto } from './is-looked-into.ts';
import type { Git, GitRun } from './open-git.ts';
import { RepoError } from './repo-error.ts';
import { whyGitFailed } from './why-git-failed.ts';

export interface ClonePlace extends FindReposOptions {
  // This box, so that no other fluxd takes a clone that this one is making for a leftover.
  readonly box: string;
}

const minute = 60_000;
const limits: GitRun = { within: 60 * minute, quietFor: 2 * minute };
const tooLong = 'The clone took too long, or nothing came for two minutes.';

const isFree = async (path: string): Promise<boolean> => {
  try {
    await lstat(path);
    return false;
  } catch (error) {
    return errorCode(error) === 'ENOENT';
  }
};

// Named after the repo, or after all of its name if there is something else already.
const freeFolder = async (place: ClonePlace, name: string): Promise<string> => {
  const parts = name.split('/').map((part) => part.replace(/^\.+/u, ''));
  const whole = parts.join('-');
  const wanted = [parts.at(-1) ?? '', whole, ...[2, 3, 4, 5].map((at) => `${whole}-${String(at)}`)];
  const paths = wanted
    .filter((one) => one !== '' && isLookedInto(one, place))
    .map((one) => join(place.top, one));
  const free = await Promise.all(paths.map((path) => isFree(path)));
  const path = paths.find((_, at) => free[at] === true);
  if (path === undefined) {
    throw new RepoError('There is no free folder name for it beside the other repos.');
  }
  return path;
};

const refuseMissing = async (top: string): Promise<void> => {
  const found = await stat(top).catch(() => null);
  if (found?.isDirectory() !== true) {
    throw new RepoError('The folder for the repos is not there on this box.');
  }
};

// Clones the repo of this name with the box's own access: https, then ssh. Gives its folder. It is
// made under another name, and gets its own only once it is whole.
export const cloneRepo = async (
  git: Git,
  place: ClonePlace,
  name: string,
  mark: GitRun['mark'] = {},
): Promise<string> => {
  const { top, box } = place;
  await refuseMissing(top);
  const making = join(top, halfClones.beginning(box) + randomUUID());
  const slash = name.indexOf('/');
  const overSsh = `git@${name.slice(0, slash)}:${name.slice(slash + 1)}`;
  const clone = (address: string): ReturnType<Git['run']> =>
    git.run(top, ['clone', '--progress', '--', address, making], { ...limits, mark });
  try {
    const first = await clone(`https://${name}`);
    if (first.how !== 'done') {
      if (first.how !== 'failed') throw whyGitFailed(first, tooLong);
      await halfClones.remove(making);
      const second = await clone(overSsh);
      if (second.how !== 'done') {
        const [https, ssh] = [first, second].map((ran) => whyGitFailed(ran, tooLong).message);
        throw new RepoError(
          https === ssh ? `${https}` : `Over https: ${String(https)} Over ssh: ${String(ssh)}`,
        );
      }
    }
    const folder = await freeFolder(place, name);
    await rename(making, folder);
    return folder;
  } catch (error) {
    if (error instanceof RepoError) throw error;
    throw new RepoError(`The clone could not be stored on this box (${errorCode(error) ?? '?'}).`);
  } finally {
    await halfClones.remove(making).catch(() => {});
  }
};
