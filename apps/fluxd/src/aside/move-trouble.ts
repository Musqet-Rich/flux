import { dirname, join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { StartError } from '../start-error.ts';
import { byHand } from './by-hand.ts';
import type { Move } from './move-mark.ts';
import { moveMark } from './move-mark.ts';
import { NotMovedError } from './not-moved-error.ts';
import { whatStays } from './what-stays.ts';

const pathOf = (error: unknown): string | undefined =>
  error instanceof Error && 'path' in error && typeof error.path === 'string'
    ? error.path
    : undefined;

const hasBox = (path: string): boolean => {
  try {
    return whatStays.hasBox(path);
  } catch {
    // It is not there, or cannot be read.
    return false;
  }
};

// What to throw when a move stopped: which file it was, why, and where the box is now.
export const moveTrouble = (error: unknown, folder: string, move: Move): unknown => {
  const code = errorCode(error);
  if (error instanceof StartError || code === undefined) return error;
  const isClash = error instanceof NotMovedError;
  const why = isClash ? `as ${error.message}` : `because of ${pathOf(error) ?? folder}: ${code}`;
  const what = `the data in ${folder} cannot be moved, ${why}.`;
  if (!moveMark.isThere(folder)) {
    return new StartError(
      `${what} All of it is still where it was. If you cannot put that right: ${byHand(folder)}`,
    );
  }
  const beside = [move.out, move.gone, move.in].flatMap((name) =>
    name === undefined ? [] : [join(dirname(folder), name)],
  );
  const places = [folder, ...beside].filter((path) => hasBox(path));
  // Either of the two can be the one of the box, and only the person can tell.
  const next = isClash
    ? 'Move one of them to another place, delete neither, and start fluxd again.'
    : 'Put that right and start fluxd again, which goes on with it.';
  return new StartError(
    `${what} It stopped half way, and what there is of the data is now in ${places.join(' and in ')}. Nothing is lost. ${next}`,
  );
};
