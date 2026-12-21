import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { SessionRecord } from '../create-session-store.ts';
import type { PrSighting } from '../pr-known.ts';
import type { PrState } from '../pr-poller-parse.ts';
import { reuseOps } from './reuse-ops.ts';

// The fresh check as the control socket wires it (ADR 0063 § 13): it reads the poller, and asks
// about a PR it cannot confirm for the caller. The worktree is this directory, so it is on disk.

const publishedEvent = {
  session: 'b1',
  seq: 3,
  ts: '2026-12-21T00:00:00Z',
  type: 'pr.published',
  payload: { provider: 'github', url: 'u', repo: 'o/n', identifier: '4', action: 'created' },
} as FluxEvent;

// Nothing GitHub said yet.
const sightings = new Map<number, PrSighting>();

const setup = (watched = true) => {
  const steps: string[] = [];
  const ops = reuseOps({
    git: () => ({ status: () => Promise.resolve([]) }),
    log: { prHistory: () => [publishedEvent] },
    prPoller: {
      known: (ref) => sightings.get(ref.number),
      watch: (session, ref) => {
        steps.push(`watch ${session} ${String(ref.number)}`);
      },
      cache: { state: () => (watched ? ({ state: 'OPEN' } as PrState) : undefined) },
    },
  });
  return { ops, steps };
};

test('the fresh check reads the poller’s state of each published PR', async () => {
  const { ops } = setup();
  const record = { session: 'b1', worktree: import.meta.dirname } as SessionRecord;
  await expect(ops.unfinished(record, 'lead')).resolves.toEqual(['it published 1 open PR: o/n#4']);
});

test('a published PR the poller no longer watches is asked about for the caller', async () => {
  const { ops, steps } = setup(false);
  const record = { session: 'b1', worktree: import.meta.dirname } as SessionRecord;
  await expect(ops.unfinished(record, 'lead')).resolves.toEqual([
    'it published 1 PR not yet confirmed merged or closed: o/n#4 (being read now: send with fresh again in a minute)',
  ]);
  expect(steps).toEqual(['watch lead 4']);
});
