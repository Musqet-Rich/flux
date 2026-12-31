import { fluxItem } from '@flux/protocol';

import { settledByHand } from '../answers/settled-by-hand.ts';
import type { Draft, LogStore } from '../log/log-store.ts';
import { team } from '../team/team.ts';
import { whoStopped } from '../team/who-stopped.ts';
import { inCircles } from './in-circles.ts';
import type { SessionLog } from './session-log.ts';
import { turnEntries } from './turn-entries.ts';

// Whether a session at rest may begin a turn by itself. Not one that waits for somebody, nor one that
// was stopped or put away. One without an account does once there is one.
const mayGoOn = (log: SessionLog, store: LogStore): boolean => {
  const run = log.state()?.run;
  if (log.isDeleted() || (run !== 'finished' && run !== 'waiting_for_account')) return false;
  if (whoStopped(store, log.session)?.did === 'stopped') return false;
  const row = team.row(store, log.session);
  return row !== undefined && settledByHand(row) === undefined;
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
  if (inCircles.atRest(log, store))
    return [...lost, gone, log.change({ run: 'needs_you', why: 'cut', background: null })];
  return [...lost, turnEntries.workLost(log, newId()), gone];
};
