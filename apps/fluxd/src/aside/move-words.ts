import { dirname, join } from 'node:path';

import type { PutBack } from './aside.ts';
import type { Move } from './move-mark.ts';

const isNew =
  'This is a new box: pair your devices again. The worktrees and the shared files stayed.';

const asThen =
  'Its members are as they were then: one that was removed since may be in again. `fluxd members` shows them.';

const finished = (folder: string, move: Move): string => {
  const beside = (name: string): string => join(dirname(folder), name);
  const out = move.out ?? move.gone;
  const gone = out === undefined ? '' : `What was in ${folder} is set aside in ${beside(out)}.`;
  const now =
    move.in === undefined
      ? isNew
      : `The box that was in ${beside(move.in)} is back in ${folder}. ${asThen}`;
  return ['a move of data was cut off, and is done now.', gone, now].filter(Boolean).join(' ');
};

// What the operator is told when a box was moved without a command of theirs that says so: that a move
// which had been cut off is done, that data of an earlier format was set aside, and that the box from before
// came back with the version from before.
export const moveWords: {
  finished: typeof finished;
  outdated: (folder: string, path: string) => string;
  cameBack: (folder: string, back: PutBack) => string;
} = {
  finished,
  outdated: (folder, path) =>
    `the data in ${folder} was written by an earlier candidate, which this one cannot read. It is set aside in ${path}. ${isNew}`,
  cameBack: (folder, { from, aside }) => {
    const later =
      aside === undefined
        ? ''
        : ` What it wrote is set aside in ${aside}, and none of it is deleted.`;
    return `the version that you went back from had data that this one cannot read. So the box that was in ${from} is back in ${folder}.${later} ${asThen}`;
  },
};
