import { boxLines } from './box-lines.ts';
import { dataText } from './data-text.ts';
import type { EndedAgents } from './end-agents.ts';
import { linesOf } from './lines-of.ts';
import type { ReadyToRemove } from './look-before-remove.ts';
import type { DataTaken } from './take-data.ts';
import type { Taken } from './take-program.ts';
import { visible } from './visible.ts';

const most = 20;

const list = (head: string, lines: readonly string[]): string[] => linesOf(head, lines, most);

// Nothing was said if it is not known. fluxd itself has made these fit for a terminal.
const atWork = (sessions: readonly string[] | undefined): string[] =>
  sessions === undefined
    ? ['Whether a session is at work now could not be found out.']
    : linesOf('These sessions are at work, and their turns end with it:', sessions, most, String);

const question = (sessions: readonly string[] | undefined): string =>
  [...atWork(sessions), 'Remove fluxd now? Your data stays.'].join('\n');

// Those of boxes that were set aside are in the same folder. git is not asked here what is in them.
const worktreeLines = (worktrees: string | undefined): string[] =>
  worktrees === undefined
    ? []
    : [`The worktrees are in ${visible(worktrees)}. Work that is nowhere else may be in them.`];

export interface Removed extends Taken {
  // Folders with nothing in them that the installer did not write down.
  readonly empty: readonly string[];
  readonly agents: EndedAgents;
  // Nothing if the data stays.
  readonly data: DataTaken | undefined;
  // What stays of the service, as the system says it.
  readonly stays: string | undefined;
}

const endedLines = (ended: number): string[] => {
  if (ended === 0) return [];
  return ended === 1
    ? ['1 program that an agent had started was ended.']
    : [`${String(ended)} programs that agents had started were ended.`];
};

const keptData = (ready: ReadyToRemove, isSet: boolean): string[] => [
  'fluxd is removed.',
  ...boxLines(ready, isSet),
  ...worktreeLines(ready.box.worktrees),
  ...list('These were set aside from it and are still there:', ready.box.aside),
];

const end = (
  ready: ReadyToRemove,
  { kept, unknown, empty, agents, data, stays }: Removed,
  isSet: boolean,
): string =>
  [
    ...(data === undefined ? keptData(ready, isSet) : dataText.end(data)),
    ...list('This was moved aside earlier and is still there:', ready.movedAway),
    ...(ready.otherService === undefined
      ? []
      : [`The service in ${visible(ready.otherService)} is of another fluxd, so it stays.`]),
    ...(stays === undefined ? [] : [stays]),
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

export const removeText = { question, atWork, end } as const;
