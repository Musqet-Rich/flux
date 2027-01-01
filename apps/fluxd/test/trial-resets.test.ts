import type { KnownEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialResets } from './trial-resets.ts';

const { queue, ended, setting } = madeEntries;

// Its account is there again at 1000.
const wrongIn = (entries: readonly KnownEntry[]): string[] => {
  const resets = new Map([
    ['work', 1000],
    ['sooner', 500],
    ['later', 2000],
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

test('whom the operator picks counts from then on, and no other setting of the box', () => {
  const box = `box/${'b'.repeat(22)}`;
  const picks = (name: string, value: unknown): string[] =>
    wrongIn([limit, setting(2, { name: `${box}/${name}`, value }), goes(600)]);
  expect(picks('current', 'a')).toEqual([]);
  expect(picks('name', 'x')).toEqual(early);
  expect(picks('go-back', true)).toEqual(early);
});

test('another account may pay before that', () => {
  expect(wrongIn([limit, goes(600), next('b')])).toEqual([]);
  expect(wrongIn([limit, goes(600), next('a')])).toEqual(early);
});

test('what another session is told of the same account later holds for both', () => {
  const told = (read: string, account = 'a'): KnownEntry =>
    ({ ...limit, session: 'two', body: { ...limit.body, read: [read], account } }) as KnownEntry;
  expect(wrongIn([limit, told('sooner'), goes(600)])).toEqual([]);
  expect(wrongIn([limit, told('later'), goes(1500)])).toEqual([
    'one carries on 500 ms before its account is there again (go)',
  ]);
  expect(wrongIn([limit, told('later', 'b'), goes(1500)])).toEqual([]);
});

test('what is said again of a turn that goes on is no second time, and another turn is', () => {
  const two = { ...limit, session: 'two', body: { ...limit.body, read: ['later'] } } as KnownEntry;
  const again = queue(1000, { id: 'go', what: 'carry_on', turn: 'other' });
  expect(wrongIn([limit, goes(1000), two, goes(1000)])).toEqual([]);
  expect(wrongIn([limit, goes(600), goes(600)])).toEqual(early);
  expect(wrongIn([limit, goes(1000), two, again])).toEqual([
    'one carries on 1000 ms before its account is there again (go)',
  ]);
});
