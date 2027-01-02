import { boxWords } from '../install/box-words.ts';
import { lineOf } from '../install/line-of.ts';
import type { ReadyToRemove } from './look-before-remove.ts';
import { typedPath } from './typed-path.ts';
import { visible } from './visible.ts';

const exported = (name: string, folder: string): string => {
  const path = typedPath(folder);
  return path === undefined
    ? `  (first set ${name} to ${visible(folder)}, which has signs in it that cannot be typed)`
    : `  export ${name}=${path}`;
};

// What a new installation needs to go on with the box. Only the file of the service may have had the variables.
const wayBack = (
  { data, program, repos }: ReadyToRemove,
  isSet: boolean,
  word?: string,
): string[] => [
  ...(isSet ? [exported('FLUXD_DATA', data)] : []),
  ...(repos === undefined ? [] : [exported('FLUXD_REPOS', repos)]),
  `  ${lineOf({ version: program.inForce.current?.version ?? '' }, word)}`,
];

// What became of the box, if its data stays.
export const boxLines = (ready: ReadyToRemove, isSet: boolean): string[] => {
  const { box } = ready;
  const data = visible(ready.data);
  if (!box.isThere) {
    return [
      `The data folder ${data} is not there now, so nothing was done to it. Once it is there again, a new installation goes on with a box in it:`,
      ...wayBack(ready, isSet, boxWords.keep),
    ];
  }
  if (box.isMoving) {
    return [
      `A box was being moved out of ${data} or into it, and that was cut off. So it is there, or beside it, or in both in parts. The line that installs, with nothing behind it, changes nothing and shows the way on:`,
      ...wayBack(ready, isSet),
    ];
  }
  return box.hasBox
    ? [
        `The box is still in ${data}, with its worktrees and shared files. A new installation goes on with it:`,
        ...wayBack(ready, isSet, boxWords.keep),
      ]
    : [`There is no box in ${data}, but the folder is still there.`];
};
