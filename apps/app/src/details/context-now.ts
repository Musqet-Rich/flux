import type { SessionRow } from '@flux/protocol';

import { commandFacts } from '../chat/command-facts.ts';
import type { ListedCommand } from '../connection/commander.ts';
import type { Fact } from './session-facts.ts';

interface Where {
  isUp: boolean;
  // Missing while it is not known.
  isAwake: boolean | undefined;
  now: number;
}

// How the last press of a button stands, if it is not done.
export interface Asked {
  text: string | undefined;
  isBad: boolean;
  // Another press adds nothing.
  isAsked: boolean;
  // What a compaction that did not come about was to keep.
  keep?: string | undefined;
}

type Row = Pick<SessionRow, 'session' | 'state'>;

const { asOf, isLost, failureText, argsOf } = commandFacts;

const count = new Intl.NumberFormat('en-GB');
const tokens = (many: number): string => `${count.format(many)} tokens`;

const sizeText = (now: number, compacted: number | null | undefined): string =>
  typeof compacted === 'number' && compacted !== now
    ? `${tokens(now)}. It was ${tokens(compacted)} after it was last compacted.`
    : tokens(now);

const whys: ReadonlyMap<string, string> = new Map([
  ['window', '. Its model has no room for more.'],
  ['room', ': the setting is too low for this session.'],
]);

// Where it compacts by itself. What its box says of another setting than this one is out of date.
const pointOf = ({ state }: Row, setting: number): { at: number; text: string } => {
  const own = state?.compactAt ?? undefined;
  return own?.setting === setting
    ? { at: own.at, text: `${tokens(own.at)}${whys.get(own.why) ?? ''}` }
    : { at: setting, text: `${tokens(setting)}, as in the settings.` };
};

// `setting`: "Compact at", as it is in force.
const facts = (row: Row, setting: number): readonly Fact[] => {
  const { context, contextCompacted } = row.state ?? {};
  return [
    {
      name: 'Size',
      value:
        typeof context === 'number'
          ? sizeText(context, contextCompacted)
          : 'Not known until its next turn is over',
    },
    { name: 'Compacts at', value: pointOf(row, setting).text },
  ];
};

// The same in short.
const about = (row: Row, setting: number): string => {
  const { context } = row.state ?? {};
  const { at } = pointOf(row, setting);
  return typeof context === 'number'
    ? `${count.format(context)} of ${tokens(at)}`
    : `Up to ${tokens(at)}`;
};

// Whether the agent has read nothing in the history that it has.
const isEmpty = ({ state }: Row): boolean => {
  const turn = state?.turn?.id;
  return turn === undefined || turn === state?.history?.after;
};

// Whether anything runs, so that the agent cannot begin anew.
const isAtWork = ({ state }: Row): boolean =>
  (state?.doing ?? 'none') !== 'none' || (state?.background ?? []).length > 0;

const wayText = ({ state }: ListedCommand, { isUp, isAwake }: Where): string => {
  if (state.state === 'sending' && !isUp) {
    return 'There is no connection. Keep this page open: it is sent once there is one.';
  }
  if (isAwake === false) return 'It is done when its box wakes.';
  if (state.state === 'sending') return 'Being sent.';
  return state.state === 'started' ? 'Its box is at it.' : 'Waits for its box.';
};

const asked = (
  all: readonly ListedCommand[],
  { session }: Row,
  name: 'session.compact' | 'session.clear',
  where: Where,
): Asked => {
  const last = all.findLast((one) => one.to === session && one.name === name);
  if (last === undefined || last.state.state === 'done') {
    return { text: undefined, isBad: false, isAsked: false };
  }
  const one = asOf(where.now, last);
  const isBad = isLost(one.state);
  const keep = argsOf(one, 'session.compact')?.keep ?? undefined;
  return isBad
    ? { text: failureText(one), isBad, isAsked: false, keep }
    : { text: wayText(one, where), isBad, isAsked: true };
};

// What the agent of a session holds, and what can be done about it (4-session-life, 3.9 and 3.10).
export const contextNow = { facts, about, isEmpty, isAtWork, asked };
