import type { DatabaseSync } from 'node:sqlite';

import type { PrWakes } from '../src/create-pr-wakes.ts';
import { createPrWakes } from '../src/create-pr-wakes.ts';
import type { PrWakeStore } from '../src/pr-wake-store.ts';
import { prWakeStore } from '../src/pr-wake-store.ts';
import type { PrPollerHarness } from './pr-poller-harness.ts';

// The background PR waits (ADR 0058) over a PR poller harness's poller, log, clock and database,
// with what each send carried and how often the tree was told. `send` answers each write; by
// default it lands.

export interface PrWakesRig {
  store: PrWakeStore;
  wakes: PrWakes;
  sent: [string, string][];
  changes: { n: number };
  // The first line of each text sent.
  heads: () => string[];
}

export const prWakesRig = (
  h: Pick<PrPollerHarness, 'poller' | 'log' | 'clock'> & { db: DatabaseSync },
  send = (): Promise<void> => Promise.resolve(),
): PrWakesRig => {
  const prs = { prPoller: h.poller, log: h.log, now: () => h.clock.ms, booted: 0 };
  const store = prWakeStore(h.db);
  const wakes = createPrWakes({ store, prs });
  const sent: [string, string][] = [];
  const changes = { n: 0 };
  wakes.connect({
    send: (session, text) => {
      sent.push([session, text]);
      return send();
    },
    changed: () => {
      changes.n += 1;
    },
  });
  const heads = (): string[] => sent.map(([, text]) => text.split('\n')[0] ?? '');
  return { store, wakes, sent, changes, heads };
};
