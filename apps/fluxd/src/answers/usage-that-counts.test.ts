// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from '../log/log-store.ts';
import type { LogWorld, Writer } from '../log/test/logs.ts';
import { logs } from '../log/test/logs.ts';
import { random } from '../log/test/random.ts';
import { slowDrive } from '../log/test/slow-drive.ts';
import { usageThatCounts } from './usage-that-counts.ts';

slowDrive();

let world: LogWorld;
let store: LogStore;
beforeEach(() => {
  world = logs.world();
  store = world.open();
});
afterEach(() => {
  world.close();
});

const own = logs.session('limited');
const isFull = (box: string): boolean => box !== logs.limited;
const used = (session = own, full = isFull): unknown => usageThatCounts(store, full, session);
const line = { name: 'large', input: 10, cost: 2 };
const ended = (
  by: Writer,
  account: string | null | undefined,
  usage: unknown = [line],
  session = own,
): string =>
  by.text(
    'turn.ended',
    { turn: 't', how: 'finished', read: [], account, usage },
    { session, term: 1 },
  );
const chosen = (by: Writer, sort: string, value: unknown, box = logs.limited): string =>
  by.text('setting', { name: `box/${box}/${sort}`, value });
const answer = (how: 'use' | 'picked'): object => ({
  answer: how,
  name: 'A_KEY',
  place: 'environment',
  from: 'environment',
});
const foundAt = (id: string, box = logs.limited): string => `${box}.${id}`;
const some = <T>(make: () => T): T[] => Array.from({ length: 12 }, make);

test('what is below zero counts nowhere, and the rest of the line does', () => {
  const a = logs.writer('a');
  const session = logs.session('a');
  const odd = { name: 'small', input: -5, output: 3, webSearches: null, cost: -40, guess: false };
  logs.give(store, ended(a, null, [line, odd], session));
  const good = { name: 'small', output: 3, webSearches: null, guess: false };
  expect(used(session)).toEqual([[line, good]]);
});

test('of a full box it counts whatever the account, as nobody has to choose one', () => {
  const a = logs.writer('a');
  const session = logs.session('a');
  logs.give(store, ended(a, 'found', [line], session), ended(a, null, [line], session));
  logs.give(store, ended(a, 'x', null, session));
  expect(used(session)).toEqual([[line], [line], undefined]);
});

test('of a limited member it counts only for an account that was chosen for it', () => {
  const [a, l] = [logs.writer('a'), logs.writer('limited')];
  logs.give(store, chosen(a, 'current', 'one'), chosen(a, 'next', 'two'));
  logs.give(store, chosen(a, 'current', 'other', logs.boxId('b')));
  logs.give(store, ended(l, 'one'), ended(l, 'two'), ended(l, 'other'));
  logs.give(store, ended(l, null), ended(l, 'other', []));
  expect(used()).toEqual([[line], [line], undefined, undefined, []]);
});

test('once chosen it counts for good, as only the box says when it used it', () => {
  const [a, l] = [logs.writer('a'), logs.writer('limited')];
  logs.give(store, chosen(a, 'current', 'one'), chosen(a, 'current', 'two'));
  logs.give(store, chosen(a, 'current', null), ended(l, 'one'), ended(l, 'two'));
  expect(used()).toEqual([[line], [line]]);
});

test('a limited member chooses nothing itself, nor by saying what it uses', () => {
  const l = logs.writer('limited');
  logs.give(store, chosen(l, 'current', 'one'), l.text('account.using', { account: 'one' }));
  logs.give(store, ended(l, 'one'));
  expect(used()).toEqual([undefined]);
});

test('a sign-in that was found there is an account once somebody said yes to it', () => {
  const [a, l] = [logs.writer('a'), logs.writer('limited')];
  logs.give(store, chosen(a, 'sign-in/yes', answer('use')), chosen(a, 'sign-in/yes', null));
  logs.give(store, chosen(a, 'sign-in/no', answer('picked')));
  logs.give(store, chosen(a, 'sign-in/its', answer('use'), logs.boxId('b')));
  const all = [foundAt('yes'), foundAt('no'), foundAt('none'), foundAt('its', logs.boxId('b'))];
  logs.give(store, ...all.map((one) => ended(l, one)));
  expect(used()).toEqual([[line], undefined, undefined, undefined]);
});

test('when a member turns out to be limited, what it used is judged again', () => {
  const full = new Set([logs.boxId('me'), logs.boxId('b')]);
  store.close();
  const isFullNow = (box: string): boolean => full.has(box);
  store = world.open({ isFull: isFullNow });
  const session = logs.session('b');
  logs.give(store, ended(logs.writer('b'), 'one', [line], session));
  expect(used(session, isFullNow)).toEqual([[line]]);
  full.delete(logs.boxId('b'));
  store.membersChanged();
  expect(used(session, isFullNow)).toEqual([undefined]);
});

// What is asked of the settings while this session's usage is read.
const settingsReadFor = (session: string): string[] => {
  const names: string[] = [];
  const counted = {
    turns: store.turns,
    settingVersions: (name: string): ReturnType<LogStore['settingVersions']> => {
      names.push(name);
      return store.settingVersions(name);
    },
  };
  usageThatCounts(counted, isFull, session);
  return names;
};

test('each setting is read once, whatever a limited member says in its turns', () => {
  const [a, l] = [logs.writer('a'), logs.writer('limited')];
  // Its own versions count for nothing, but they have to be looked through.
  logs.give(store, chosen(a, 'current', 'one'), ...some(() => chosen(l, 'current', 'its')));
  const accounts = Array.from({ length: 40 }, (_, at) => `made-up-${at}`);
  const found = [foundAt('x'), foundAt('y'), foundAt('x'), foundAt('y')];
  logs.give(store, ...['one', 'its', ...accounts, ...found].map((account) => ended(l, account)));
  const once = ['current', 'next', 'sign-in/x', 'sign-in/y'];
  expect(settingsReadFor(own)).toEqual(once.map((last) => `box/${logs.limited}/${last}`));
});

test('for a full box no setting is read', () => {
  const session = logs.session('a');
  logs.give(store, ended(logs.writer('a'), 'one', [line], session));
  expect(settingsReadFor(session)).toEqual([]);
});

test('a cost that no turn can have is not known, from any box', () => {
  const a = logs.writer('a');
  const session = logs.session('a');
  const costing = (cost: number): string => ended(a, null, [{ name: 'large', cost }], session);
  logs.give(store, costing(1_000_000), costing(1_000_001), costing(1e308));
  expect(used(session)).toEqual([
    [{ name: 'large', cost: 1_000_000 }],
    [{ name: 'large' }],
    [{ name: 'large' }],
  ]);
});

test.each([1, 2, 3, 4])('the same in any order of arrival, seed %i', (seed) => {
  const dice = random(seed);
  const [a, b, l] = [logs.writer('a'), logs.writer('b'), logs.writer('limited')];
  const accounts = ['one', 'two', 'three', `${logs.limited}.key`, null];
  const written = [
    ...[a, b].map((by) =>
      some(() => chosen(by, dice.pick(['current', 'next']), dice.pick(['one', 'two', null]))),
    ),
    [
      ...some(() => chosen(l, 'current', 'three')),
      ...some(() => ended(l, dice.pick(accounts), [{ ...line, cost: dice.below(9) - 4 }])),
    ],
  ];
  logs.give(store, ...written.flat());
  const expected = used();
  expect(expected).toHaveLength(12);
  for (let round = 0; round < 6; round += 1) {
    store.close();
    world.close();
    world = logs.world();
    store = world.open();
    const left = structuredClone(written);
    while (left.some((texts) => texts.length > 0)) {
      logs.give(store, ...dice.pick(left).splice(0, 1 + dice.below(5)));
      // Asked in between, as nothing of an earlier answer may stay.
      used();
    }
    expect(used()).toEqual(expected);
  }
});
