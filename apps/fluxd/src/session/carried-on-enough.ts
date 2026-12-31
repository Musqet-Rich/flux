import { fluxItem } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { sinceTurn } from '../team/since-turn.ts';
import { whoStopped } from '../team/who-stopped.ts';
import { isItsOwn } from './is-its-own.ts';
import type { SessionLog } from './session-log.ts';

// So many "carry on" in a row are enough, however far apart.
const most = 3;

// Whether the agent carried on so often since anybody had a word with it, or a turn finished on something
// else that it was given. Of the turns that did not finish none counts, as something else sees to those.
export const carriedOnEnough = (log: SessionLog, store: LogStore): boolean => {
  const word = whoStopped(store, log.session);
  const since = word?.did === 'started' ? word.at : 0;
  let count = 0;
  for (const turn of sinceTurn.ends(store, log.session)) {
    const { body, time } = turn;
    if (time < since) break;
    if (isItsOwn(turn)) continue;
    const read = body.read.flatMap((id) => store.queueItem(log.session, id)?.body ?? []);
    if (read.some((one) => fluxItem.isWritten(one))) break;
    if (body.how !== 'finished') continue;
    if (!read.some(({ what }) => what === 'carry_on')) break;
    count += 1;
  }
  return count >= most;
};
