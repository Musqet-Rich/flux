import { ids } from '@flux/protocol';

import type { BackgroundWork } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import { oneLine } from './one-line.ts';
import type { SessionLog } from './session-log.ts';

// What the agent has left running by now.
export const backgroundEntry = (log: SessionLog, work: readonly BackgroundWork[]): Draft => {
  const before = log.state()?.background ?? [];
  const list = work
    // The log takes no other id, and no button could name it.
    .filter(({ id }) => ids.isRandom(id))
    .map(({ id, description, sort }) => ({
      id,
      title: oneLine(description) || id,
      since: before.find((one) => one.id === id)?.since ?? log.now(),
      sort: sort ?? null,
    }));
  return log.change({ background: list.length === 0 ? null : list });
};
