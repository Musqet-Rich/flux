import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { SessionRecord } from '../create-session-store.ts';
import type { PrSighting } from '../pr-known.ts';
import type { PrState } from '../pr-poller-parse.ts';
import { reuseOps } from './reuse-ops.ts';

// The reuse ops as the control socket wires them (ADR 0063 § 13): a revive watches the session's
// published PRs again once it is back, and the fresh check reads the poller. The worktree is this
// directory, so it is on disk.

const publishedEvent = {
  session: 'b1',
  seq: 3,
  ts: '2026-12-21T00:00:00Z',
  type: 'pr.published',
  payload: { provider: 'github', url: 'u', repo: 'o/n', identifier: '4', action: 'created' },
} as FluxEvent;

// Nothing GitHub said yet.
const sightings = new Map<number, PrSighting>();

const setup = (unarchive: () => Promise<void>, watched = true) => {
  const steps: string[] = [];
  const ops = reuseOps({
    git: () => ({ status: () => Promise.resolve([]) }),
    log: { prHistory: () => [publishedEvent] },
    prPoller: {
      observe: (event) => {
        steps.push(`observe ${event.type} ${String(event.seq)}`);
      },
      known: (ref) => sightings.get(ref.number),
      watch: (session, ref) => {
        steps.push(`watch ${session} ${String(ref.number)}`);
      },
      cache: { state: () => (watched ? ({ state: 'OPEN' } as PrState) : undefined) },
    },
    unarchive: (session) => {
      steps.push(`unarchive ${session}`);
      return unarchive();
    },
  });
  return { ops, steps };
};

test('a revive unarchives, then watches each PR it published again', async () => {
  const { ops, steps } = setup(() => Promise.resolve());
  await ops.unarchiveSession('b1');
  expect(steps).toEqual(['unarchive b1', 'observe pr.published 3']);
});

test('a refused revive watches nothing', async () => {
  const { ops, steps } = setup(() => Promise.reject(new Error('full')));
  await expect(ops.unarchiveSession('b1')).rejects.toThrow('full');
  expect(steps).toEqual(['unarchive b1']);
});

test('the fresh check reads the poller’s state of each published PR', async () => {
  const { ops } = setup(() => Promise.resolve());
  const record = { session: 'b1', worktree: import.meta.dirname } as SessionRecord;
  await expect(ops.unfinished(record, 'lead')).resolves.toEqual(['it published 1 open PR: o/n#4']);
});

test('a published PR the poller no longer watches is asked about for the caller', async () => {
  const { ops, steps } = setup(() => Promise.resolve(), false);
  const record = { session: 'b1', worktree: import.meta.dirname } as SessionRecord;
  await expect(ops.unfinished(record, 'lead')).resolves.toEqual([
    'it published 1 PR not yet confirmed merged or closed: o/n#4 (being read now: send with fresh again in a minute)',
  ]);
  expect(steps).toEqual(['watch lead 4']);
});
