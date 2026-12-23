import type { FluxEvent } from '@flux/protocol';

import { createSessionLog } from '../src/client/create-session-log.ts';
import { logCache } from '../src/store/log-cache.ts';
import { logWindow } from '../src/store/log-window.ts';
import { sessionFacts } from '../src/store/session-facts.ts';
import { sessionLogs } from '../src/store/session-logs.ts';
import type { LogView } from '../src/store/store-state.ts';
import { storeInternals } from './store-internals.ts';

// Session `s1`'s log as the store holds it, the whole of `events` in the device's cache, for
// tests of what the screen asks of it. `reads` lists each read back; past `most` they are never
// answered, so a screen that asks for ever fails its test instead of hanging it.

const most = 50;

export interface HeldLog {
  view: () => LogView | undefined;
  reads: (number | undefined)[];
  // More events, as one sync brings them.
  land: (events: FluxEvent[]) => void;
  older: (to?: number) => Promise<boolean>;
  hold: (floor: number | null) => void;
}

export const heldLog = (events: FluxEvent[]): HeldLog => {
  const { i } = storeInternals();
  const log = createSessionLog('s1');
  const live = { thinking: null, context: null, changes: 0 };
  logWindow.add(i, log, { facts: sessionFacts.empty(), tail: [] }, live);
  const land = (more: FluxEvent[]): void => {
    log.applyPage(more);
    logWindow.publish(i, log);
  };
  land(events);
  for (const open of i.logs.values()) logCache.flush(i, open);
  const reads: (number | undefined)[] = [];
  return {
    view: () => i.state.logs['s1'],
    reads,
    land,
    older: (to) => {
      reads.push(to);
      return reads.length > most
        ? Promise.withResolvers<boolean>().promise
        : sessionLogs.older(i, 's1', to);
    },
    hold: (floor) => {
      logWindow.hold(i, 's1', floor);
    },
  };
};
