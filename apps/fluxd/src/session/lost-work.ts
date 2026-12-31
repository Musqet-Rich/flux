import { fluxItem } from '@flux/protocol';

import { settledByHand } from '../answers/settled-by-hand.ts';
import type { Draft, LogStore } from '../log/log-store.ts';
import { team } from '../team/team.ts';
import { whoStopped } from '../team/who-stopped.ts';
import { carriedOnEnough } from './carried-on-enough.ts';
import { isItsOwn } from './is-its-own.ts';
import type { SessionLog } from './session-log.ts';
import { turnEntries } from './turn-entries.ts';

// Work that ends again so soon after a "carry on" would end once more.
const soon = 60 * 60_000;

// Whether a session at rest may begin a turn by itself. Not one that waits for somebody, nor one that
// was stopped or put away. One without an account does once there is one.
const mayGoOn = (log: SessionLog, store: LogStore): boolean => {
  const run = log.state()?.run;
  if (log.isDeleted() || (run !== 'finished' && run !== 'waiting_for_account')) return false;
  if (whoStopped(store, log.session)?.did === 'stopped') return false;
  const row = team.row(store, log.session);
  return row !== undefined && settledByHand(row) === undefined;
};

// Whether the last turn that it was given was a "carry on", and not long ago.
const hadCarriedOn = (log: SessionLog, store: LogStore): boolean => {
  const last = store.turns(log.session).findLast((one) => !isItsOwn(one));
  const isSoon = last !== undefined && Math.abs(log.now() - last.time) < soon;
  return (
    isSoon &&
    last.body.read.some((id) => store.queueItem(log.session, id)?.body.what === 'carry_on')
  );
};

export interface LostWorkParts {
  readonly log: SessionLog;
  readonly store: LogStore;
  readonly newId: () => string;
}

// What an agent had left running, and that ended with it after its last turn was over: for the person,
// and for the agent, which hears of it in no other way (6-director, 3.3). Whoever wrote already goes first,
// and "carry on" is there only once.
// `gone`: the entry that takes it off the session. As with a "carry on" that is cut, the person has to look
// if that was the last thing it was told a moment ago, or if it was told so too often in a row. Or an agent
// that always dies at rest would go on for ever.
export const lostWork = ({ log, store, newId }: LostWorkParts, gone: Draft): Draft[] => {
  const lost = turnEntries.lost(log);
  const waiting = log.waiting();
  if (lost.length === 0 || waiting.some(({ from }) => from === 'operator') || !mayGoOn(log, store))
    return [...lost, gone];
  const told = waiting.find((one) => fluxItem.isOfItsWork(one));
  if (told) return [...lost, turnEntries.alsoLost(log, told), gone];
  if (hadCarriedOn(log, store) || carriedOnEnough(log, store))
    return [...lost, gone, log.change({ run: 'needs_you', why: 'cut', background: null })];
  return [...lost, turnEntries.workLost(log, newId()), gone];
};
