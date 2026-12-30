import { entry } from '@flux/protocol';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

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

const session = logs.session('a');
const say = (by: Writer, text: string, stamp: number, term = 1): string =>
  by.text('msg.agent', { turn: 't', text }, { session, term, stamp });
const state = (by: Writer, folder: string, stamp: number): string =>
  by.text('session.state', { run: 'finished', doing: 'none', folder }, { session, term: 1, stamp });
const many = (by: Writer, count: number, from = 1): string[] =>
  Array.from({ length: count }, (_one, at) => say(by, `m${from + at}`, from + at));

const page = (asked: object = {}) => {
  const answer = store.page({ session, seen: {}, ...asked });
  if (typeof answer === 'string') throw new TypeError(answer);
  const shown = logs.bodies(answer.entries) as { text?: string; folder?: string }[];
  return { ...answer, shown: shown.map((body) => body.text ?? body.folder) };
};
const texts = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_one, at) => `m${from + at}`);

test('the newest 50 first, then the 50 before, down to the beginning', () => {
  const a = logs.writer('a');
  logs.give(store, ...many(a, 120));
  const end = page();
  expect(end).toMatchObject({ shown: texts(71, 120), older: true, seen: { [a.log]: 120 } });
  const middle = page({ before: { log: a.log, seq: 71 }, seen: end.seen });
  expect(middle).toMatchObject({ shown: texts(21, 70), older: true });
  const start = page({ before: { log: a.log, seq: 21 }, seen: end.seen });
  expect(start).toMatchObject({ shown: texts(1, 20), older: false });
});

test('an app that is after an old message gets all from there on at once', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, ...many(a, 200), say(b, 'other', 500, 2));
  const at = (seq: number): object => ({ log: a.log, seq });
  const before = at(181);
  expect(page({ before, until: at(20) })).toMatchObject({ shown: texts(20, 180), older: true });
  expect(page({ before: at(20) })).toMatchObject({ shown: texts(1, 19), older: false });
  expect(page({ before, until: at(1) })).toMatchObject({ shown: texts(1, 180), older: false });
  expect(page({ until: at(20) }).shown).toEqual([...texts(20, 200), 'other']);
  // Nearer than a page, behind it, or not there: as without it.
  const plain = { shown: texts(131, 180), older: true };
  expect(page({ before, until: at(150) })).toMatchObject(plain);
  expect(page({ before, until: at(190) })).toMatchObject(plain);
  expect(page({ before, until: at(999) })).toMatchObject(plain);
});

test('also then a page is no larger than any', () => {
  const a = logs.writer('a');
  const long = Array.from({ length: 80 }, (_one, at) =>
    say(a, `${at}`.padEnd(50_000, 'x'), at + 1),
  );
  logs.give(store, ...long);
  const { entries, older } = page({ until: { log: a.log, seq: 1 } });
  expect(entries.length).toBeLessThan(50);
  expect(older).toBe(true);
});

test('a session of exactly one page has nothing older', () => {
  logs.give(store, ...many(logs.writer('a'), 50));
  expect(page()).toMatchObject({ shown: texts(1, 50), older: false });
});

test('a page is 50 messages, and all that stands between them comes with them', () => {
  const a = logs.writer('a');
  const turn = { turn: 't', how: 'finished', read: [] };
  const rest = (at: number): string[] => [
    a.text('note', { text: `note ${at}` }, { session, term: 1, stamp: 10 * at + 1 }),
    a.text('poll', { text: `poll ${at}` }, { session, term: 1, stamp: 10 * at + 2 }),
    a.text('turn.ended', turn, { session, term: 1, stamp: 10 * at + 3 }),
  ];
  const turns = Array.from({ length: 51 }, (_one, at) => [say(a, `m${at}`, 10 * at), ...rest(at)]);
  logs.give(store, ...turns.flat());
  const end = page();
  expect(end.shown).toHaveLength(200);
  expect(end).toMatchObject({ older: true, shown: { 0: 'm1', 1: 'note 1', 2: 'poll 1' } });
  expect(page({ before: { log: a.log, seq: 5 } })).toMatchObject({
    shown: ['m0', 'note 0', 'poll 0', undefined],
    older: false,
  });
  expect(page({ newer: true, seen: { [a.log]: 4 } }).shown).toHaveLength(200);
  expect(page({ newer: true })).toMatchObject({ entries: [], older: true });
});

test('what the operator sent is a message too', () => {
  const a = logs.writer('a');
  const asked = { id: 'q', from: 'operator', turn: 't', text: 'asked' };
  logs.give(store, a.text('msg.user', asked, { session, term: 1 }), ...many(a, 50, 2));
  expect(page()).toMatchObject({ shown: texts(2, 51), older: true });
});

test('a senseless message is not one of the 50', () => {
  const a = logs.writer('a');
  const m1 = say(a, 'm1', 1);
  const senseless = Array.from({ length: 50 }, () =>
    a.text('msg.agent', { text: 'no turn' }, { session, term: 1, stamp: 9 }),
  );
  logs.give(store, m1, ...senseless);
  expect(page()).toMatchObject({ shown: ['m1'], older: false });
  expect(page({ newer: true }).shown).toEqual(['m1']);
});

test('the order is by term, stamp, log and number, whatever came first', () => {
  const [b, a, a2] = [logs.writer('b'), logs.writer('a', 'x'), logs.writer('a', 'y')];
  logs.give(store, say(b, '6', 1, 2), say(a2, '4', 7), say(a2, '5', 7), say(a, '1', 6));
  logs.give(store, say(a, '2', 7), say(a, '3', 7));
  expect(page().shown).toEqual(['1', '2', '3', '4', '5', '6']);
});

test('of a value only the version in force is in a page, on the page where it was written', () => {
  const a = logs.writer('a');
  logs.give(store, state(a, '/1', 1), say(a, 'x', 2), state(a, '/2', 3), ...many(a, 50, 4));
  expect(page().shown).toEqual(texts(4, 53));
  expect(page({ before: { log: a.log, seq: 4 } }).shown).toEqual(['x', '/2']);
});

test('late messages, changes of owner and kinds from a later 3.x are in it; senseless ones not', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  const position = { log: a.log, seq: 1 };
  const owner = { box: logs.boxId('b'), how: 'taken', position };
  logs.give(store, say(a, 'x', 1), say(a, 'late', 2));
  logs.give(store, a.text('msg.agent', { text: 'no turn' }, { session, term: 1, stamp: 3 }));
  logs.give(store, a.text('poll', { text: 'poll' }, { session, term: 1, stamp: 4 }));
  logs.give(store, b.text('session.owner', owner, { session, term: 2, stamp: 5 }));
  logs.give(
    store,
    b.text('session.owner', { ...owner, box: logs.boxId('a') }, { session, term: 3, stamp: 6 }),
  );
  expect(logs.bodies(page().entries)).toMatchObject([
    { text: 'x' },
    { text: 'late' },
    { text: 'poll' },
    { box: logs.boxId('b') },
    { box: logs.boxId('a') },
  ]);
});

test('a box that holds less than the app has seen says so, and gives nothing', () => {
  const a = logs.writer('a');
  logs.give(store, ...many(a, 3));
  for (const asked of [{}, { newer: true }, { before: { log: a.log, seq: 2 } }]) {
    expect(store.page({ session, seen: { [a.log]: 4 }, ...asked })).toBe('behind');
    expect(store.page({ session, seen: { [a.log]: 3 }, ...asked })).not.toBe('behind');
  }
  expect(store.page({ session, seen: { [logs.writer('b').log]: 1 } })).toBe('behind');
});

test('nothing is before a place that is not in the session, or that is gone', () => {
  const a = logs.writer('a');
  logs.give(store, ...many(a, 2), entry.writeHole(a.log, 3));
  logs.give(store, logs.writer('b').text('setting', { name: 'send', value: 'queue' }));
  for (const before of [
    { log: a.log, seq: 3 },
    { log: a.log, seq: 9 },
    { log: logs.writer('b').log, seq: 1 },
  ]) {
    expect(store.page({ session, seen: {}, before })).toBe('unknown_place');
  }
});

test('what is new since the app looked, from every log, in order', () => {
  const [a, b] = [logs.writer('a', 'x'), logs.writer('a', 'y')];
  logs.give(store, say(a, '1', 1), state(a, '/1', 2));
  const { seen } = page();
  logs.give(store, say(b, '3', 30), say(a, '2', 20), state(a, '/2', 40), state(a, '/3', 50));
  const newer = page({ seen, newer: true });
  expect(newer.shown).toEqual(['2', '3', '/3']);
  expect(newer).toMatchObject({ seen: { [a.log]: 5, [b.log]: 1 }, older: false });
  expect(page({ seen: newer.seen, newer: true }).shown).toEqual([]);
});

test('more than a page of new ones is not given', () => {
  const [a, b] = [logs.writer('a', 'x'), logs.writer('a', 'y')];
  logs.give(store, ...many(a, 25), ...many(b, 25, 26));
  expect(page({ newer: true })).toMatchObject({ shown: texts(1, 50), older: false });
  logs.give(store, say(a, 'one more', 99));
  expect(page({ newer: true })).toMatchObject({ entries: [], seen: {}, older: true });
});

test('an older page does not claim that newer entries were seen', () => {
  const a = logs.writer('a');
  logs.give(store, ...many(a, 60));
  const { seen } = page();
  logs.give(store, say(a, 'new', 99));
  expect(page({ seen, before: { log: a.log, seq: 11 } }).seen).toEqual(seen);
  expect(page({ seen, newer: true }).shown).toEqual(['new']);
});

const other = (by: Writer): string => by.text('setting', { name: 'send', value: 'queue' });

test('`seen` has the whole of each log that holds the session, and no other log', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, say(a, '1', 1), other(a), other(b));
  expect(page().seen).toEqual({ [a.log]: 2 });
  expect(store.page({ session: logs.session('b'), seen: {} })).toEqual({
    entries: [],
    queue: [],
    beside: [],
    seen: {},
    older: false,
  });
});

const upTo = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_one, at) => String(from + at));

test('a page of long messages has the newest that fit into 2 MB, and the pages leave nothing out', () => {
  const a = logs.writer('a');
  const long = 'x'.repeat(200_000);
  logs.give(
    store,
    ...Array.from({ length: 25 }, (_one, at) => say(a, `${at + 1} ${long}`, at + 1)),
  );
  const numbers = ({ shown }: ReturnType<typeof page>): (string | undefined)[] =>
    shown.map((text) => text?.split(' ')[0]);
  const end = page();
  expect(numbers(end)).toEqual(upTo(16, 25));
  expect(end.older).toBe(true);
  const middle = page({ before: { log: a.log, seq: 16 } });
  expect(numbers(middle)).toEqual(upTo(6, 15));
  expect(middle.older).toBe(true);
  const start = page({ before: { log: a.log, seq: 6 } });
  expect(numbers(start)).toEqual(upTo(1, 5));
  expect(start.older).toBe(false);

  const newer = (last: number): ReturnType<typeof page> =>
    page({ newer: true, seen: { [a.log]: last } });
  expect(numbers(newer(15))).toEqual(upTo(16, 25));
  expect(newer(14)).toMatchObject({ entries: [], older: true, seen: { [a.log]: 14 } });
});
