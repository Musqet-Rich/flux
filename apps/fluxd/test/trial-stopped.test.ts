import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialStopped } from './trial-stopped.ts';

const { ended, opens, refuses, stops } = madeEntries;

test('a turn that was stopped needs somebody who stopped that turn', () => {
  const wrong = ['one was stopped in it, and nobody asked for that'];
  expect(trialStopped([ended(2, { turn: 'it', how: 'stopped' })])).toEqual(wrong);
  expect(trialStopped([ended(2, { turn: 'it', how: 'cut' })])).toEqual([]);
  const stop = stops(1, 'one', 'app');
  expect(trialStopped([stop, ended(2, { turn: 'it', how: 'stopped' })])).toEqual([]);
  expect(trialStopped([stop, ended(2, { turn: 'next', how: 'stopped' })])).toHaveLength(1);
  const own = opens(1, 'it', 'agent');
  expect(trialStopped([own, ended(2, { turn: 'it', how: 'stopped' })])).toEqual([]);
});

test('a Stop that was refused stopped nobody', () => {
  const entries = [stops(1, 'one', 'app'), ended(3, { turn: 'it', how: 'stopped' })];
  expect(trialStopped(entries)).toEqual([]);
  expect(trialStopped([...entries, refuses(4, 'another')])).toEqual([]);
  expect(trialStopped([...entries, refuses(4, 'stop-1')])).toHaveLength(1);
});
