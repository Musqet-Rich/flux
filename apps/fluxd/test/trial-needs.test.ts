import type { KnownEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialNeeds } from './trial-needs.ts';
import type { Tried } from './trial-ways.ts';

const { queue, ended, opens, report, rests, setting, settles, stops, updates } = madeEntries;
const minute = 60_000;

// What is not right if nothing else happens in a quarter of an hour.
const wrongOf = (entries: readonly KnownEntry[]): string[] => {
  const quiet = Array.from({ length: 15 }, (_, at) => ended((at + 1) * minute, {}));
  return trialNeeds({
    entries: [...entries, ...quiet],
    asleep: [],
    restarts: [],
    team: {
      directors: ['boss', 'next'],
      members: new Map([['one', ['builder']]]),
      builders: ['builder'],
    },
  } as unknown as Tried);
};

// Its Builder reports that it is blocked, and then this happens.
const wrongIn = (...then: readonly KnownEntry[]): string[] => {
  const blocked = report(0, 'builder', 'need');
  return wrongOf([
    rests(0),
    { ...blocked, body: { ...blocked.body, kind: 'blocked' } } as KnownEntry,
    ...then,
  ]);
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

test('nor for the time that an update waits', () => {
  const held = [updates(minute, 'waiting'), updates(10 * minute, 'updated')];
  expect(wrongIn(...held)).toEqual([]);
});

const waiting = (time: number): KnownEntry => ({
  ...queue(time, { id: 'word', from: 'session:lead', status: 'waiting' }),
  session: 'builder',
});

test('a Builder with a message that an update holds up need not say that it needs somebody', () => {
  const need = { ...rests(2, { run: 'needs_you', why: 'failed', since: 2 }), session: 'builder' };
  const next = { ...opens(11, 'next', 'message'), session: 'builder' };
  const after = [updates(5, 'restarting'), updates(9, 'updated'), rests(10), next];
  const untold = 'builder needs somebody, and nobody is told (failed)';
  expect(wrongIn(waiting(1), updates(1, 'waiting'), need, ...after)).not.toContain(untold);
  // What somebody wrote only later is no reason to have said nothing.
  expect(wrongIn(updates(1, 'waiting'), need, waiting(3), ...after)).toContain(untold);
});

const done = report(0, 'builder', 'need');
const but = (one: KnownEntry, so: object): KnownEntry =>
  ({ ...one, body: { ...one.body, ...so } }) as KnownEntry;

test('a Lead is woken for a Builder that is done as well, and not for one that only informs', () => {
  expect(wrongOf([rests(0), done])).toEqual(hit);
  expect(wrongOf([rests(0), but(done, { kind: 'progress' })])).toEqual([]);
  expect(wrongOf([rests(0), but(done, { kind: 'progress', needs: 'manager' })])).toEqual(hit);
  expect(wrongOf([rests(0), but(done, { kind: 'stopped', code: 'stopped' })])).toEqual([]);
  expect(wrongOf([rests(0), done, settles(1, 'one')])).toEqual([]);
});

test('once it was given that report it is not, unless that came back unread', () => {
  const given = queue(1, { id: 'wake', what: 'wake', reports: [{ id: 'need' }] });
  const back = but(given, { status: 'removed', reports: null });
  expect(wrongOf([rests(0), done, given])).toEqual([]);
  expect(wrongOf([rests(0), done, given, back])).toEqual(hit);
  // Another message still brings it.
  const again = but(given, { id: 'again' });
  expect(wrongOf([rests(0), done, given, again, back])).toEqual([]);
});

// Each of these has nothing to do, and the Lead is done.
const directed = [
  { ...rests(0), session: 'boss' },
  { ...rests(0), session: 'next' },
  setting(0, { name: 'director', value: 'boss' }),
  report(0, 'one', 'need'),
];

test('whoever is Director is woken for a Lead, and nobody else', () => {
  const late = 'is free and not woken for need';
  expect(wrongOf(directed)).toEqual([`boss ${late}`]);
  const chosen = setting(1, { name: 'director', value: 'next' });
  expect(wrongOf([...directed, chosen])).toEqual([`next ${late}`]);
  expect(wrongOf([...directed, setting(1, { name: 'director', value: null })])).toEqual([]);
  // A Director cannot be settled.
  expect(wrongOf([...directed, settles(1, 'boss')])).toEqual([`boss ${late}`]);
});

// The first Director was given these.
const wake = (reports: { id: string; upTo?: boolean }[]): KnownEntry => ({
  ...queue(1, { id: 'wake', what: 'wake', reports }),
  session: 'boss',
});

test('what one Director was given wakes no other, nor what is older than one that it was named', () => {
  const chosen = setting(1, { name: 'director', value: 'next' });
  expect(wrongOf([...directed, wake([{ id: 'need' }]), chosen])).toEqual([]);
  const newer = report(0, 'one', 'newer');
  expect(wrongOf([...directed, newer, wake([{ id: 'newer', upTo: true }])])).toEqual([]);
  expect(wrongOf([...directed, newer, wake([{ id: 'need', upTo: true }])])).toEqual([
    'boss is free and not woken for newer',
  ]);
  expect(wrongOf([...directed, newer, wake([{ id: 'newer' }])])).toEqual([
    'boss is free and not woken for need',
  ]);
});
