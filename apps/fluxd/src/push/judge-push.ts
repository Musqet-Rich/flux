import type { Notifications, PushNotice, SessionRow, SessionState } from '@flux/protocol';

import { isQuiet } from './is-quiet.ts';
import { pushTitle } from './push-title.ts';
import type { Whose } from './whose-it-is.ts';

export interface JudgeOptions {
  // This box.
  self: string;
  // Since when the session is as it is. A mark from before that is about something else.
  since: number;
  whose: Whose;
  setting: Notifications;
  // Its agent told the phone itself in its last turn what it wanted to be known.
  hasTold?: boolean;
  now: number;
}

type Sort = 'needs-you' | 'idle' | 'done';

// By the code. One of a later version has the words for all.
const needs: ReadonlyMap<string, string> = new Map([
  ['question', 'It asks you something.'],
  ['failed', 'Its last turn failed.'],
  ['cut', 'Its work was cut off.'],
  ['away', 'Its box was away. Is it to go on?'],
  ['held', 'Messages are held until you say so.'],
  ['worktree_failed', 'Its worktree could not be made.'],
  ['context_full', 'Its context is full.'],
  ['sign_in', 'A sign-in needs your yes or no.'],
  ['other_account', 'Its box is signed in to another account.'],
  ['no_answer', 'It does not say which account it uses.'],
  ['no_agent', 'Its agent was not found on its box.'],
  ['unusable_agent', 'Its agent cannot be used on its box.'],
  ['service', 'The service cannot be reached.'],
]);

const words: Partial<Record<Sort, string>> = {
  done: 'It has finished.',
  idle: 'Its turn is over.',
};

// `done`: its turn is finished, and nothing waits or runs any more. `idle`: its turn is finished,
// also if something it started still runs. A turn that a person stopped is neither.
const sortsOf = ({ queued }: SessionRow, state: SessionState): Sort[] => {
  if (state.run === 'needs_you') return ['needs-you'];
  if (state.run !== 'finished' || state.turn?.how !== 'finished') return [];
  const hasMore = queued > 0 || (state.background ?? []).length > 0;
  return hasMore ? ['idle'] : ['done', 'idle'];
};

// The mark is about a turn. Something else can come up after that one was seen, before the next one
// starts, and nobody has seen that.
const isSeen = ({ seen, stamps }: SessionRow, { turn }: SessionState, since: number): boolean =>
  typeof turn?.id === 'string' && seen === turn.id && (stamps?.seen ?? 0) >= since;

// What is to be sent about a session as it is now: nothing, nothing before quiet hours are over, or
// this (3-security, 3.8). A session with a manager is for that one to look after. If it has none that could
// answer, what it needs is for the operator, but nobody asked to hear that it has finished.
export const judgePush = (
  row: SessionRow,
  { self, since, whose, setting, hasTold = false, now }: JudgeOptions,
): 'nothing' | 'wait' | PushNotice => {
  const { session, state, owner, deleted } = row;
  if (!state || owner !== self) return 'nothing';
  if (typeof deleted === 'number' || whose === 'manager') return 'nothing';
  if (isSeen(row, state, since)) return 'nothing';
  const sorts = sortsOf(row, state).filter((one) => whose === 'operator' || one === 'needs-you');
  // Nobody chose that it fails, so that is told in any case.
  if (hasTold && (state.run === 'finished' || state.why === 'question')) return 'nothing';
  const sort = sorts.find((one) => setting[one] === true);
  if (sort === undefined) return 'nothing';
  // What only tells that something went well is no use hours later.
  if (isQuiet(setting, now)) return sort === 'needs-you' ? 'wait' : 'nothing';
  return {
    title: pushTitle(row.title),
    text: words[sort] ?? needs.get(state.why ?? '') ?? 'It needs you.',
    tag: `${session}/${state.turn?.id ?? ''}`,
    session,
  };
};
