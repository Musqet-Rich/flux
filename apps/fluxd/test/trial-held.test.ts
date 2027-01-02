import type { KnownEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialHeld } from './trial-held.ts';
import { trialStands } from './trial-stands.ts';

const { opens, rests, queue, ended, updates } = madeEntries;
const minute = 60_000;

test.for(['waiting', 'restarting'] as const)('nothing begins while an update is %s', (state) => {
  const during = (by: 'message' | 'agent'): string[] =>
    trialHeld.wrong([updates(1, state), opens(2, 'new', by)]);
  expect(during('message')).toEqual(['one begins a turn (message) while an update waits']);
  expect(during('agent')).toEqual([]);
});

test('a turn that ran before goes on, and after the update others begin', () => {
  const ran = [opens(1, 'old', 'message'), updates(2, 'waiting'), opens(3, 'old', 'message')];
  expect(trialHeld.wrong(ran)).toEqual([]);
  expect(trialHeld.wrong([...ran, updates(4, 'failed'), opens(5, 'new', 'message')])).toEqual([]);
});

test('what waits while an update does has not stood still meanwhile', () => {
  const word = queue(0, { id: 'word', from: 'operator', status: 'waiting' });
  const stands = (...its: readonly KnownEntry[]): string[] => {
    const entries = [rests(0), word, ...its, ended(12 * minute, {})];
    return trialStands({ entries, asleep: [], gone: [], came: new Map(), restarts: [] });
  };
  expect(stands()).toHaveLength(1);
  expect(stands(updates(minute, 'waiting'), updates(10 * minute, 'updated'))).toEqual([]);
});

test('an update holds until it says more, and no longer than its fluxd runs', () => {
  const entries = [updates(minute, 'waiting'), updates(60 * minute, 'looking')];
  const spans = (...restarts: readonly number[]): unknown => trialHeld.spans({ entries, restarts });
  const until = (to: number): unknown => [{ from: minute, to }];
  expect(spans()).toEqual(until(60 * minute));
  // Killed, and the next one says nothing of it.
  expect(spans(0, 3 * minute, 5 * minute)).toEqual(until(3 * minute));
  // It began in the moment in which its fluxd started.
  expect(spans(minute)).toEqual(until(60 * minute));
  expect(spans(70 * minute)).toEqual(until(60 * minute));
});
