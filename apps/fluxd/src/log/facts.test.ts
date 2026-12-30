// @full-writes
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
const setting = (by: Writer, value: string, stamp: number): string =>
  by.text('setting', { name: 'send', value }, { stamp });
const state = (by: Writer, folder: string, term: number, stamp: number, of = session): string =>
  by.text(
    'session.state',
    { run: 'finished', doing: 'none', folder },
    { session: of, term, stamp },
  );
const owner = (
  by: Writer,
  box: string,
  term: number,
  stamp: number,
  position: { log: string; seq: number },
): string =>
  by.text(
    'session.owner',
    { box: logs.boxId(box), how: 'taken', position },
    { session, term, stamp },
  );
const folder = (): unknown => store.values('session.state', session)[0]?.body.folder;
const sendValue = (): unknown => store.values('setting')[0]?.body.value;
// The stamp this box would give, with its clock at 0.
const nextStamp = (): number | undefined => {
  store.close();
  store = world.open({ now: () => 0 });
  return store.append([{ kind: 'account.using', body: { account: null } }])[0]?.stamp;
};

test('the highest stamp is in force, then the highest log, whichever came last', () => {
  const [a, b, c] = [logs.writer('a'), logs.writer('b'), logs.writer('c')];
  logs.give(store, setting(b, 'queue', 9), setting(a, 'steer', 8));
  expect(sendValue()).toBe('queue');
  logs.give(store, setting(c, 'steer', 9));
  expect(sendValue()).toBe('steer');
  logs.give(store, setting(a, 'queue', 9));
  expect(sendValue()).toBe('steer');
});

test('a higher term wins over any stamp', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, state(a, '/old', 1, 100));
  logs.give(store, owner(b, 'b', 2, 5, { log: a.log, seq: 1 }), state(b, '/new', 2, 6));
  expect(folder()).toBe('/new');
});

test('of a value this box does not understand, the newest that it does stays in force', () => {
  const a = logs.writer('a');
  logs.give(store, setting(a, 'queue', 1), setting(a, 'by-post', 2));
  expect(sendValue()).toBe('queue');
  expect(store.odd()).toEqual({ senseless: 1, damaged: 0, lost: 0 });
});

test('what a box that is not the owner writes does not count', () => {
  const [a, c] = [logs.writer('a'), logs.writer('c')];
  logs.give(store, state(a, '/a', 1, 1), state(c, '/c', 1, 9), state(c, '/c', 7, 10));
  expect(folder()).toBe('/a');
});

test('what the old owner wrote after the position is late, in that log and in every later one', () => {
  const [before, a, after, b] = [
    logs.writer('a', 'zz'),
    logs.writer('a', 'mm'),
    logs.writer('a', 'aa'),
    logs.writer('b'),
  ];
  logs.give(store, state(before, '/before', 1, 10));
  logs.give(store, state(a, '/position', 1, 20), state(a, '/late', 1, 30));
  logs.give(store, state(after, '/later', 1, 40));
  expect(folder()).toBe('/later');
  logs.give(store, owner(b, 'b', 2, 25, { log: a.log, seq: 1 }));
  expect(folder()).toBe('/position');
  // Also what comes now.
  logs.give(store, state(after, '/later still', 1, 50), state(a, '/late', 1, 51));
  expect(folder()).toBe('/position');
});

test('a log opened after the position is late even if the box had been put back to a backup', () => {
  // Its new log began with a stamp below the last of the old one, which the backup lacked.
  const [a, after, b] = [logs.writer('a', 'x'), logs.writer('a', 'y'), logs.writer('b')];
  logs.give(store, state(a, '/1', 1, 10), state(a, '/2', 1, 100));
  logs.give(store, owner(b, 'b', 2, 200, { log: a.log, seq: 1 }), state(after, '/3', 1, 50));
  expect(folder()).toBe('/1');
});

test('a log opened before the one with the position counts whole, whatever its last stamps', () => {
  const [a, after, b] = [logs.writer('a', 'x'), logs.writer('a', 'y'), logs.writer('b')];
  logs.give(store, state(a, '/1', 1, 10), state(after, '/2', 1, 50));
  logs.give(store, owner(b, 'b', 2, 200, { log: after.log, seq: 1 }));
  // What the backup lacked comes back from another box.
  logs.give(store, state(a, '/3', 1, 100));
  expect(folder()).toBe('/3');
});

test('an owner is cut off by the next one, not by the last', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, state(a, '/1', 1, 1), state(a, '/late', 1, 2));
  logs.give(store, owner(b, 'b', 2, 10, { log: a.log, seq: 1 }));
  logs.give(store, owner(a, 'a', 3, 20, { log: b.log, seq: 1 }));
  expect(folder()).toBe('/1');
});

test('while the entry of the term between is missing, the position of a later one says nothing', () => {
  const [a, b, c] = [logs.writer('a'), logs.writer('b'), logs.writer('c')];
  logs.give(store, setting(b, 'queue', 10), state(a, '/1', 1, 50));
  logs.give(store, owner(c, 'c', 3, 90, { log: b.log, seq: 1 }));
  expect(folder()).toBe('/1');
});

test('of two that took a session in one term, the winner alone decides', () => {
  const [a, b, c] = [logs.writer('a'), logs.writer('b'), logs.writer('c')];
  logs.give(store, state(a, '/1', 1, 1), state(a, '/2', 1, 2));
  logs.give(store, owner(b, 'b', 2, 10, { log: a.log, seq: 1 }), state(b, '/b', 2, 50));
  expect(folder()).toBe('/b');
  logs.give(store, owner(c, 'c', 2, 11, { log: a.log, seq: 2 }));
  expect(folder()).toBe('/2');
  logs.give(store, state(c, '/c', 2, 12));
  expect(folder()).toBe('/c');
});

test('a position in a log that has not come yet is judged again when it comes', () => {
  const [a, after, b] = [logs.writer('a', 'x'), logs.writer('a', 'y'), logs.writer('b')];
  // The taker's own entry says roughly when, until then.
  logs.give(store, owner(b, 'b', 2, 100, { log: a.log, seq: 1 }), state(after, '/later', 1, 60));
  expect(folder()).toBe('/later');
  logs.give(store, state(a, '/position', 1, 50));
  expect(folder()).toBe('/position');
});

test('a position in a log that is gone altogether still cuts off the later logs', () => {
  const [a, after, b] = [logs.writer('a', 'x'), logs.writer('a', 'y'), logs.writer('b')];
  logs.give(store, entry.writeHole(a.log, 1), owner(b, 'b', 2, 100, { log: a.log, seq: 1 }));
  logs.give(store, state(after, '/later', 1, 160));
  expect(folder()).toBeUndefined();
});

test('a note counts from a box that has lost the session', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, owner(b, 'b', 2, 1, { log: a.log, seq: 1 }));
  logs.give(store, a.text('note', { text: 'n' }, { session, term: 2, stamp: 70 }));
  expect(nextStamp()).toBe(71);
});

test('what does not count raises no stamp, and what is only not understood does', () => {
  const [a, c] = [logs.writer('a'), logs.writer('c')];
  logs.give(store, state(a, '/a', 1, 20), state(c, '/c', 1, 90));
  expect(nextStamp()).toBe(21);
  logs.give(store, a.text('poll.opened', {}, { stamp: 40 }));
  expect(nextStamp()).toBe(41);
  logs.give(store, setting(a, 'by-post', 60));
  expect(nextStamp()).toBe(61);
});

test('its own entries raise its stamps even if they do not count', () => {
  const mine = logs.session('me');
  const b = logs.writer('b');
  const late = {
    kind: 'session.state' as const,
    session: mine,
    term: 1,
    body: { run: 'finished', doing: 'none' },
  };
  const taken = b.text(
    'session.owner',
    { box: logs.boxId('b'), how: 'taken', position: { log: logs.writer('me', 'old').log, seq: 1 } },
    { session: mine, term: 2, stamp: 5 },
  );
  logs.give(store, taken);
  const [first, second] = store.append([late, late]);
  expect(store.values('session.state', mine)).toEqual([]);
  expect([first?.stamp, second?.stamp]).toEqual([1000, 1001]);
});

test.each([null, 5, [], 'x'])(
  'a known kind with %j for a body is kept, and does nothing',
  (body) => {
    logs.give(store, logs.writer('a').text('setting', body));
    expect(store.odd()).toEqual({ senseless: 1, damaged: 0, lost: 0 });
    expect(store.values('setting')).toEqual([]);
  },
);

test('its own entries go on raising its stamps after they were cut off', () => {
  const mine = logs.session('me');
  const body = { run: 'finished', doing: 'none' };
  store.append([
    { kind: 'session.state', session: mine, term: 1, body },
    { kind: 'session.state', session: mine, term: 1, body },
  ]);
  const position = { log: store.log, seq: 1 };
  const taken = { box: logs.boxId('b'), how: 'taken', position };
  logs.give(
    store,
    logs.writer('b').text('session.owner', taken, { session: mine, term: 2, stamp: 5 }),
  );
  expect(nextStamp()).toBe(1002);
});

test('values are asked for by kind, of all sessions or of one', () => {
  const a = logs.writer('a');
  const other = logs.session('a', 's2');
  logs.give(store, state(a, '/1', 1, 1), state(a, '/2', 1, 2, other), setting(a, 'queue', 3));
  expect(store.values('session.state').map((one) => one.session)).toEqual([session, other]);
  expect(store.values('session.state', other)).toHaveLength(1);
  expect(store.values('queue')).toEqual([]);
});
