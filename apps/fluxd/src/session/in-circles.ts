import type { QueueItem } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { carriedOnEnough } from './carried-on-enough.ts';
import { isItsOwn } from './is-its-own.ts';
import type { SessionLog } from './session-log.ts';

// What ends again so soon after a "carry on" would end once more.
const soon = 60 * 60_000;

type Ended = ReturnType<LogStore['turns']>[number];

const lastGiven = (log: SessionLog, store: LogStore): Ended | undefined =>
  store.turns(log.session).findLast((one) => !isItsOwn(store, log.session, one));

// Whether the last turn that it was given was a "carry on", and not long ago.
const hadCarriedOn = (log: SessionLog, store: LogStore): boolean => {
  const last = lastGiven(log, store);
  const isSoon = last !== undefined && Math.abs(log.now() - last.time) < soon;
  return (
    isSoon &&
    last.body.read.some((id) => store.queueItem(log.session, id)?.body.what === 'carry_on')
  );
};

// Whether one more "carry on" would only have it do the same again.
const atRest = (log: SessionLog, store: LogStore): boolean =>
  hadCarriedOn(log, store) || carriedOnEnough(log, store);

const isWord = (one: QueueItem): boolean => fluxItem.isWritten(one) && one.onlyToKnow !== true;

// The same once it crashed in a turn that it opened by itself, as about its work: each "carry on" between
// two of those finishes or fails, and nothing else would end that. One that the service or the account ended
// is no part of it, and has limits of its own. `given`: in that turn. Whoever wrote, in the turn on the last
// one or since, wants it to go on. But not for ever: what they wrote may wait for its files, or behind
// each "carry on". The count begins anew with their word, so it needs no exception.
const inItsOwnTurn = (log: SessionLog, store: LogStore, given: readonly QueueItem[]): boolean => {
  if (carriedOnEnough(log, store, true)) return true;
  const last = lastGiven(log, store);
  if (last?.body.how === 'out') return false;
  const read = last?.body.read.flatMap((id) => store.queueItem(log.session, id)?.body ?? []) ?? [];
  const isAsked = [...read, ...given, ...log.waiting()].some((one) => isWord(one));
  return !isAsked && hadCarriedOn(log, store);
};

// Whether an agent would do the same again on each "carry on", and end again.
export const inCircles = { carriedOnEnough, atRest, inItsOwnTurn };
