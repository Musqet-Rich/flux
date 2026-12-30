import { lstat } from 'node:fs/promises';

import type { PathBytes } from '../changes/path-text.ts';
import { errorCode } from '../error-code.ts';

const none = new Set(['ENOENT', 'ENOTDIR']);

const isRepo = async (path: PathBytes): Promise<boolean> => {
  try {
    await lstat(Buffer.from(`${path}/.git`, 'latin1'));
    return true;
  } catch (error) {
    if (none.has(errorCode(error) ?? '')) return false;
    throw error;
  }
};

// After how many of these parts the nearest repo around the last one begins, by what is on the disk.
// 0 if that is the folder of the session, and nothing if there is none from there on. git itself
// passes over a repo that it cannot read, and answers for the one above it, or says that there is none.
export const ownRepo = async (
  folder: string,
  parts: readonly PathBytes[],
): Promise<number | undefined> => {
  const top = Buffer.from(folder).toString('latin1');
  const places = [0, ...parts.map((_, at) => at + 1)];
  const are = await Promise.all(
    places.map((depth) => isRepo([top, ...parts.slice(0, depth)].join('/'))),
  );
  const depth = are.lastIndexOf(true);
  return depth === -1 ? undefined : depth;
};
