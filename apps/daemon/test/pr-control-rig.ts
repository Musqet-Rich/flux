import { setImmediate } from 'node:timers/promises';

import type { PrControlOptions } from '../src/pr-control.ts';
import type { PrPollerHarness } from './pr-poller-harness.ts';
import { prPollerHarness } from './pr-poller-harness.ts';

// The PR tools' daemon side (ADR 0045) over the real poller, log and session store, GitHub faked
// at the `gh` boundary: a test polls by calling `tick`, as the poller's timer would.

// The harness's poller reads at this time; the tools' clock starts there too.
const start = Date.parse('2026-12-04T20:00:00Z');

const setup = (): { h: PrPollerHarness; options: PrControlOptions; clock: { ms: number } } => {
  const h = prPollerHarness();
  const clock = { ms: start };
  return { h, options: { prPoller: h.poller, log: h.log, now: () => clock.ms, booted: 0 }, clock };
};

const status = { type: 'pr.status', session: 's1', repo: 'o/r', number: 7 } as const;
const wait = (until: 'checks' | 'review' | 'clean' | 'merged' | 'change', more = {}) => ({
  ...status,
  type: 'pr.wait' as const,
  until,
  ...more,
});

// Lets a waiting call reach its next `polled` after a tick.
const settle = (): Promise<void> => setImmediate();

const pending = async (promise: Promise<unknown>): Promise<boolean> => {
  const marker = Symbol('pending');
  await settle();
  return (await Promise.race([promise, Promise.resolve(marker)])) === marker;
};

export const prControlRig = { setup, status, wait, settle, pending };
