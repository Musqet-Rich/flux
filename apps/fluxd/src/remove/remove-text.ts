import { boxWords } from '../install/box-words.ts';
import { lineOf } from '../install/line-of.ts';
import { quoted } from '../install/quoted.ts';
import type { EndedAgents } from './end-agents.ts';
import type { ReadyToRemove } from './look-before-remove.ts';
import type { Taken } from './take-program.ts';

const most = 20;

const list = (head: string, lines: readonly string[]): string[] =>
  lines.length === 0
    ? []
    : [
        head,
        ...lines.slice(0, most).map((line) => `  ${line}`),
        ...(lines.length > most ? [`  and ${String(lines.length - most)} more`] : []),
      ];

const question = (sessions: readonly string[] | undefined): string =>
  [
    ...(sessions === undefined
      ? ['Whether a session is at work now could not be found out.']
      : list('These sessions are at work, and their turns end with it:', sessions)),
    'Remove fluxd now? Your data stays.',
  ].join('\n');

// Those of boxes that were set aside are in the same folder. git is not asked here what is in them.
const worktreeLines = (worktrees: string | undefined): string[] =>
  worktrees === undefined
    ? []
    : [`The worktrees are in ${worktrees}. Work that is nowhere else may be in them.`];

// What a new installation needs to go on with the box. Only the file of the service may have had the variables.
const wayBack = (
  { data, program, repos }: ReadyToRemove,
  isSet: boolean,
  word?: string,
): string[] => [
  ...(isSet ? [`  export FLUXD_DATA=${quoted(data)}`] : []),
  ...(repos === undefined ? [] : [`  export FLUXD_REPOS=${quoted(repos)}`]),
  `  ${lineOf({ version: program.inForce.current?.version ?? '' }, word)}`,
];

const boxLines = (ready: ReadyToRemove, isSet: boolean): string[] => {
  const { data, box } = ready;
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

export interface Removed extends Taken {
  // Folders with nothing in them that the installer did not write down.
  readonly empty: readonly string[];
  readonly agents: EndedAgents;
}

const endedLines = (ended: number): string[] => {
  if (ended === 0) return [];
  return ended === 1
    ? ['1 program that an agent had started was ended.']
    : [`${String(ended)} programs that agents had started were ended.`];
};

const end = (
  ready: ReadyToRemove,
  { kept, unknown, empty, agents }: Removed,
  isSet: boolean,
): string =>
  [
    'fluxd is removed.',
    ...boxLines(ready, isSet),
    ...worktreeLines(ready.box.worktrees),
    ...list('These were set aside from it and are still there:', ready.box.aside),
    ...list('This was moved aside earlier and is still there:', ready.movedAway),
    ...(ready.otherService === undefined
      ? []
      : [`The service in ${ready.otherService} is of another fluxd, so it stays.`]),
    ...list(
      'These stay, as they are not from the installer or were changed since. Move them away before you install again:',
      kept,
    ),
    ...list(
      'This stays, as the list of the installer does not say whether it is as it was:',
      unknown,
    ),
    ...list('These folders are empty. Delete them if you do not need them:', empty),
    ...list('Of what agents had started:', [...agents.running, ...agents.others]),
    ...endedLines(agents.ended),
    '',
  ].join('\n');

export const removeText = { question, end } as const;
