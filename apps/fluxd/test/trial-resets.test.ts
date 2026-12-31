import type { KnownEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialResets } from './trial-resets.ts';

const { queue, ended, setting } = madeEntries;

// Its account is there again at 1000.
const wrongIn = (entries: readonly KnownEntry[]): string[] => {
  const resets = new Map([
    ['work', 1000],
    ['later', 500],
  ]);
  return trialResets({ entries, resets } as unknown as Parameters<typeof trialResets>[0]);
};

const limit = ended(1, { how: 'out', reason: 'limit', read: ['work'], account: 'a' });
const goes = (time: number): KnownEntry =>
  queue(time, { id: 'go', what: 'carry_on', turn: 'next' });
const next = (account: string): KnownEntry => ended(700, { turn: 'next', read: ['go'], account });
const early = ['one carries on 400 ms before its account is there again (go)'];

test('nobody carries on before the account is there again', () => {
  expect(wrongIn([limit, goes(600)])).toEqual(early);
  expect(wrongIn([limit, goes(1000)])).toEqual([]);
});

test('a turn that the agent opened by itself changes nothing', () => {
  expect(wrongIn([limit, ended(2, {}), goes(600)])).toEqual(early);
});

test('what the operator chooses for the box counts from then on, but not its name', () => {
  expect(wrongIn([limit, setting(2, { name: 'box/b/current', value: 'a' }), goes(600)])).toEqual(
    [],
  );
  expect(wrongIn([limit, setting(2, { name: 'box/b/name', value: 'x' }), goes(600)])).toEqual(
    early,
  );
});

test('another account may pay before that', () => {
  expect(wrongIn([limit, goes(600), next('b')])).toEqual([]);
  expect(wrongIn([limit, goes(600), next('a')])).toEqual(early);
});

test('it is there sooner if another session was told so', () => {
  const other = { ...limit, session: 'two', body: { ...limit.body, read: ['later'] } };
  expect(wrongIn([limit, other as KnownEntry, goes(600)])).toEqual([]);
});
