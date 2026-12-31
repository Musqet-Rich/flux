import type { KnownEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialNeeds } from './trial-needs.ts';
import type { Tried } from './trial-ways.ts';

const { queue, ended, report, rests, stops } = madeEntries;
const minute = 60_000;

// Its Builder reports that it is blocked, and then this happens, in a quarter of an hour.
const wrongIn = (...then: readonly KnownEntry[]): string[] => {
  const blocked = report(0, 'builder', 'need');
  const quiet = Array.from({ length: 15 }, (_, at) => ended((at + 1) * minute, {}));
  const entries = [rests(0), { ...blocked, body: { ...blocked.body, kind: 'blocked' } }, ...then];
  return trialNeeds({
    entries: [...entries, ...quiet],
    asleep: [],
    team: { directors: [], members: new Map([['one', ['builder']]]), builders: ['builder'] },
  } as unknown as Tried);
};

const hit = ['one is free and not woken for need'];
const word = { ...queue(0, { id: 'word', from: 'operator' }), session: 'builder' };

test('a Lead that is free is woken for what its Builder needs', () => {
  expect(wrongIn()).toEqual(hit);
  expect(wrongIn(stops(0, 'builder', 'session:one'))).toEqual(hit);
});

test('not if the operator stopped that Builder since, until somebody has it go on', () => {
  const stop = stops(0, 'builder', 'app:phone');
  expect(wrongIn(stop)).toEqual([]);
  expect(wrongIn(stop, word)).toEqual(hit);
});
