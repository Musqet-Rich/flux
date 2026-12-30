// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

const [me, session] = [logs.boxId('me'), logs.session('a')];

let world: LogWorld;
let store: LogStore;
let now: number;
beforeEach(() => {
  world = logs.world();
  now = 1000;
  store = world.open({ now: () => now });
});
afterEach(() => {
  world.close();
});

const item = (by: Writer, id: string, more: object = {}, at: object = {}): string => {
  const body = { id, from: 'operator', mode: 'queue', status: 'waiting', ...more };
  return by.text('queue', body, { session, term: 1, ...at });
};
const queued = (of = session): string[] => store.queue(of).map(({ body }) => body.id);

test('the queue has steers first, then goes by the first entry of each message', () => {
  const a = logs.writer('a');
  logs.give(store, ...['one', 'two', 'three', 'four'].map((id) => item(a, id)));
  logs.give(store, item(a, 'elsewhere', {}, { session: logs.session('a', 's2') }));
  expect(queued()).toEqual(['one', 'two', 'three', 'four']);
  // Sent now; given; edited; given and come back.
  logs.give(store, item(a, 'four', { mode: 'steer' }), item(a, 'two', { status: 'given' }));
  logs.give(store, item(a, 'one', { message: { text: 'edited' } }), item(a, 'late'));
  expect(queued()).toEqual(['four', 'one', 'three', 'late']);
  expect(store.queue(session)[1]?.body.message?.text).toBe('edited');
  logs.give(store, item(a, 'two', { status: 'held' }), item(a, 'three', { status: 'removed' }));
  expect(queued()).toEqual(['four', 'one', 'two', 'late']);
  expect(queued(logs.session('a', 's2'))).toEqual(['elsewhere']);
  expect(queued(logs.session('b'))).toEqual([]);
});

test('a message keeps its place when another box takes the session over', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, item(a, 'one'), item(a, 'two'));
  const taken = { box: logs.boxId('b'), how: 'taken', position: { log: a.log, seq: 2 } };
  logs.give(store, b.text('session.owner', taken, { session, term: 2, stamp: 10 }));
  const next = { term: 2, stamp: 11 };
  logs.give(store, item(b, 'two', { status: 'held' }, next), item(b, 'new', {}, next));
  logs.give(store, item(b, 'one', { status: 'held' }, next));
  // Late, so it does not count.
  logs.give(store, item(a, 'zero', {}, { stamp: 3 }));
  // Nor does what a box writes that never had it.
  logs.give(store, item(logs.writer('c'), 'new', {}, { stamp: 1 }));
  expect(queued()).toEqual(['one', 'two', 'new']);
});

test('the queue comes with the end of a session and with what is new, not with older pages', () => {
  const a = logs.writer('a');
  const waiting = item(a, 'old', { later: { kept: true } });
  const say = (): string =>
    a.text('msg.agent', { turn: 't', text: 'x' }, { session, term: 1, stamp: store.last(a.log) });
  logs.give(store, waiting);
  for (let at = 0; at < 6; at += 1) logs.give(store, ...Array.from({ length: 10 }, say));
  const end = store.page({ session, seen: {} });
  expect(end).toMatchObject({ queue: [waiting], older: true });
  const seen = { [a.log]: store.last(a.log) };
  expect(store.page({ session, seen, newer: true })).toMatchObject({ queue: [waiting] });
  // More than a page of new ones.
  expect(store.page({ session, seen: {}, newer: true })).toEqual({
    entries: [],
    seen: {},
    older: true,
    queue: [waiting],
    beside: [],
  });
  expect(store.page({ session, seen, before: { log: a.log, seq: 30 } })).not.toHaveProperty(
    'queue',
  );
  logs.give(store, item(a, 'old', { status: 'given' }, { stamp: 99 }));
  expect(store.page({ session, seen: {} })).toMatchObject({ queue: [] });
});

test('the turns of a session are all there, also one that came too late to count', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  const taken = { box: logs.boxId('b'), how: 'taken', position: { log: a.log, seq: 1 } };
  const end = (by: Writer, turn: string, at: object): string =>
    by.text('turn.ended', { turn, how: 'finished', read: [] }, { session, term: 1, ...at });
  logs.give(store, end(a, 'one', { stamp: 1 }));
  logs.give(store, b.text('session.owner', taken, { session, term: 2, stamp: 10 }));
  logs.give(store, end(b, 'three', { term: 2, stamp: 11 }), end(a, 'two', { stamp: 3 }));
  logs.give(store, end(a, 'elsewhere', { session: logs.session('a', 's2') }));
  expect(store.turns(session).map(({ body }) => body.turn)).toEqual(['one', 'two', 'three']);
  expect(store.turns(session, 2).map(({ body }) => body.turn)).toEqual(['two', 'three']);
});

test('active is when the chat last showed something, by the clock of this box', () => {
  const a = logs.writer('a');
  const at = { session, term: 1 };
  expect(store.activity(session)).toEqual({ queued: 0, active: undefined });
  const created = { agent: 'x', title: 't', message: { text: 't' } };
  logs.give(store, a.text('session.created', created, { session, time: 100 }));
  expect(store.activity(session)).toEqual({ queued: 0, active: 100 });
  logs.give(store, a.text('msg.agent', { turn: 't', text: 'x' }, { ...at, time: 200 }));
  logs.give(store, item(a, 'm', {}, { time: 300 }), item(a, 'n', { status: 'held' }));
  const state = { run: 'finished', doing: 'none', folder: null };
  logs.give(store, a.text('session.state', state, { ...at, time: 400 }));
  logs.give(store, a.text('session.mark', { name: 'seen', value: 't' }, { session, time: 500 }));
  expect(store.activity(session)).toEqual({ queued: 2, active: 200 });
  logs.give(store, a.text('msg.agent', { turn: 't', text: 'x' }, { ...at, time: 4000 }));
  // The clock of that box is 3 seconds ahead.
  store.met(logs.boxId('a'), now + 3000);
  expect(store.activity(session)).toEqual({ queued: 2, active: 1000 });
  store.met(logs.boxId('a'), now + 5000);
  expect(store.activity(session).active).toBe(0);
});

test('the last thing in the chat counts for that also if this box does not know its kind', () => {
  const a = logs.writer('a');
  const created = { agent: 'x', title: 't', message: { text: 't' } };
  const at = { session, term: 1 };
  logs.give(store, a.text('later', {}, { session, time: 50 }));
  expect(store.activity(session).active).toBe(50);
  logs.give(store, a.text('session.created', created, { session, time: 100 }));
  logs.give(store, a.text('msg.agent', { turn: 't', text: 'x' }, { ...at, time: 5000 }));
  logs.give(store, a.text('later', {}, { ...at, time: 6000 }));
  expect(store.activity(session).active).toBe(6000);
});

test('what an owner of before wrote late does not make a session active', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  const taken = { box: logs.boxId('b'), how: 'taken', position: { log: a.log, seq: 1 } };
  const say = (time: number, stamp: number): string =>
    a.text('msg.agent', { turn: 't', text: 'x' }, { session, term: 1, time, stamp });
  logs.give(store, say(1, 1), say(900, 50));
  expect(store.activity(session).active).toBe(900);
  logs.give(store, b.text('session.owner', taken, { session, term: 2, stamp: 9, time: 20 }));
  expect(store.activity(session).active).toBe(20);
  // Nor one that never owned it.
  const strange = { session, term: 2, time: 900, stamp: 99 };
  logs.give(store, logs.writer('c').text('msg.agent', { turn: 't', text: 'x' }, strange));
  expect(store.activity(session).active).toBe(20);
});

const command = (by: Writer, id: string, until = 2000, more: object = {}): string => {
  const by1 = `app:${logs.boxId('app')}`;
  return by.text('command', { id, to: me, name: 'x', args: {}, by: by1, until, ...more });
};

test('what a session asked for in its last turn is by itself, and after the turn before', () => {
  const a = logs.writer('a');
  const by = `session:${session}`;
  const ended = (turn: string, stamp: number): string =>
    a.text('turn.ended', { turn, how: 'finished', read: [] }, { session, term: 1, stamp });
  const asks = (id: string, stamp: number, more: object = {}): string =>
    a.text('command', { id, to: me, name: 'x', args: {}, by, until: 2000, ...more }, { stamp });
  const asked = (turn: string): string[] => store.askedIn(session, turn).map(({ body }) => body.id);
  logs.give(store, asks('first', 1), ended('one', 2), asks('second', 3));
  const other = `session:${logs.session('a', 's2')}`;
  logs.give(store, asks('another', 4, { by: other, args: { of: session } }), asks('third', 5));
  expect(asked('two')).toEqual(['second', 'third']);
  logs.give(store, ended('two', 6), asks('later', 7));
  // Its own end takes nothing away.
  expect(asked('two')).toEqual(['second', 'third', 'later']);
  expect(asked('three')).toEqual(['later']);
});

test('in its first turn that goes by when the session was made', () => {
  const a = logs.writer('a');
  const created = { agent: 'x', title: 't', message: { text: 't' } };
  const body = { to: me, name: 'x', args: {}, by: `session:${session}`, until: 2000 };
  logs.give(store, a.text('command', { ...body, id: 'before' }, { stamp: 1 }));
  logs.give(store, a.text('session.created', created, { session, stamp: 2 }));
  logs.give(store, a.text('command', { ...body, id: 'one' }, { stamp: 3 }));
  expect(store.askedIn(session, 'one').map((one) => one.body.id)).toEqual(['one']);
});
const result = (by: Writer, id: string, state = 'done'): string =>
  by.text('command.result', { id, state });
const open = (): string[] => store.openCommands().map(({ body }) => body.id);

test('a command is open until it has a result that is an end, however late it is', () => {
  const a = logs.writer('a');
  const ids = ['done', 'failed', 'refused', 'started', 'waiting'];
  logs.give(store, ...ids.map((id) => command(a, id)));
  expect(open()).toEqual(ids);
  const mine = logs.writer('me', 'before');
  logs.give(store, ...ids.slice(0, 4).map((id) => result(mine, id, id)));
  expect(open()).toEqual(['started', 'waiting']);
  // Whoever is to do it has to say that it expired.
  now = 9e12;
  expect(open()).toEqual(['started', 'waiting']);
  logs.give(store, result(mine, 'started', 'failed'), result(mine, 'waiting', 'refused'));
  expect(open()).toEqual([]);
  // The result can be here first.
  logs.give(store, result(mine, 'early'), command(logs.writer('b'), 'early'));
  expect(open()).toEqual([]);
});

test('the oldest is first, and of two with one id only the first counts', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(
    store,
    a.text('later', {}),
    a.text('later', {}),
    command(a, 'x', 2000),
    command(a, 'z'),
  );
  logs.give(store, command(b, 'y'), command(b, 'x', 1500));
  expect(open()).toEqual(['y', 'x', 'z']);
  expect(store.command('x')).toMatchObject({ log: b.log, body: { until: 1500 } });
  logs.give(store, result(a, 'x'));
  expect(open()).toEqual(['y', 'z']);
});

test('the commands to a session are found, the newest first, whatever came of them', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  const [one, two] = [`${me}-one`, `${me}-two`];
  logs.give(
    store,
    command(a, 'first', 2000, { to: one }),
    command(a, 'other', 2000, { to: two }),
    command(a, 'of-the-box'),
    command(a, 'second', 2000, { to: one }),
    result(a, 'first'),
  );
  logs.give(store, command(b, 'third', 2000, { to: one }), command(b, 'first', 2000, { to: one }));
  const found = (whose: string): string[] =>
    [...store.commandsTo(whose)].map(({ body }) => body.id);
  expect(found(one).toSorted()).toEqual(['first', 'second', 'third']);
  expect(found(one).indexOf('second')).toBeLessThan(found(one).indexOf('first'));
  expect(found(two)).toEqual(['other']);
  expect(found(`${me}-three`)).toEqual([]);
});

test('what a limited member says of a command for others is no result', () => {
  const [a, limited] = [logs.writer('a'), logs.writer('limited')];
  logs.give(store, result(limited, 'its'));
  logs.give(store, command(a, 'its', 2000, { to: logs.limited }), command(a, 'mine'));
  logs.give(store, result(limited, 'mine'));
  expect(open()).toEqual(['mine']);
  expect(store.results('mine')).toEqual([]);
  expect(store.results('its')).toHaveLength(1);
});

test('all the results of a command are found by its id, oldest first', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, result(b, 'x', 'started'), result(b, 'x'), result(b, 'y'));
  const [first, second] = store.after(b.log, 0);
  // A cancel can come before what it withdraws.
  expect(store.command('x')).toBeUndefined();
  expect(store.results('x').map(({ text }) => text)).toEqual([first, second]);
  const text = command(a, 'x', 10, { to: logs.boxId('b') });
  logs.give(store, text);
  expect(store.command('x')?.text).toBe(text);
  expect(store.results('x')).toHaveLength(2);
  expect(store.results('z')).toEqual([]);
});

test('and that also if they are in the logs of two boxes', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, a.text('command.result', { id: 'x', state: 'done' }, { stamp: 9 }));
  logs.give(store, b.text('command.result', { id: 'x', state: 'started' }, { stamp: 3 }));
  expect(store.results('x').map(({ body }) => body.state)).toEqual(['started', 'done']);
});

// It was a minute, not a second, when each result went over all others. Only the time of the
// processor counts, as other programs may keep the machine busy.
test('thousands of results of one command are taken, worked out and erased quickly', () => {
  const before = process.cpuUsage();
  const by = logs.writer('limited');
  const its = logs.session('limited');
  const a = logs.writer('a');
  logs.give(store, command(a, 'x', 2000, { to: its }));
  for (const state of ['started', 'done']) {
    logs.give(store, ...Array.from({ length: 5000 }, () => result(by, 'x', state)));
  }
  expect(store.results('x')).toHaveLength(10_000);
  expect(open()).toEqual([]);
  store.close();
  store = world.open({ version: '3.0.1', now: () => 1e12 });
  logs.give(store, a.text('session.deleted', { deleted: true }, { session: its, time: 1 }));
  store.erase(its);
  expect(store.results('x')).toEqual([]);
  const { user, system } = process.cpuUsage(before);
  expect((user + system) / 1_000_000).toBeLessThan(15);
});

test('a command whose result was erased with a session is not open again', () => {
  const a = logs.writer('a');
  const opened = { id: 'open', state: 'done', answer: { session } };
  const older = command(logs.writer('b'), 'open');
  logs.give(store, command(a, 'sent', 9, { to: session }), result(a, 'sent'));
  logs.give(store, command(a, 'open'), a.text('command.result', opened));
  logs.give(store, a.text('session.deleted', { deleted: true }, { session, time: 1 }));
  now = 1e12;
  store.erase(session);
  expect(open()).toEqual([]);
  // A second copy, from a box that was away.
  logs.give(store, older);
  expect(open()).toEqual([]);
});

test('the commands to a session come the newest first, by the stamps and not as they arrived', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  const to = (by: Writer, id: string, stamp: number, more: object = {}): string => {
    const body = { id, to: session, name: 'session.continue', args: {}, until: 9e12, ...more };
    return by.text('command', { ...body, by: `app:${logs.boxId('app')}` }, { stamp });
  };
  logs.give(store, to(b, 'last', 30), to(a, 'first', 10), to(a, 'second', 20));
  // Of another one, and one that takes this one over: that goes to a box.
  const take = { to: logs.boxId('b'), name: 'session.take', args: { session, term: 1 } };
  logs.give(store, to(a, 'other', 40, { to: logs.session('b') }), to(a, 'take', 50, take));
  expect([...store.commandsTo(session)].map(({ body }) => body.id)).toEqual([
    'last',
    'second',
    'first',
  ]);
});

test('one message is found as it is now, also once it is out of the queue', () => {
  const a = logs.writer('a');
  const version = (id: string, status: string, of = session): string =>
    a.text('queue', { id, from: 'operator', status, mode: 'queue' }, { session: of, term: 1 });
  logs.give(store, version('one', 'waiting'), version('two', 'waiting'), version('one', 'removed'));
  const statusOf = (id: string, of = session): string | undefined =>
    store.queueItem(of, id)?.body.status;
  expect([statusOf('one'), statusOf('two'), statusOf('three')]).toEqual([
    'removed',
    'waiting',
    undefined,
  ]);
  expect(statusOf('one', logs.session('b'))).toBeUndefined();
});

test('the last words are those of the session, or of one turn of it', () => {
  const a = logs.writer('a');
  const says = (turn: string, text: string): string =>
    a.text('msg.agent', { turn, text }, { session, term: 1 });
  logs.give(store, says('one', 'Red?'), says('one', 'Blue?'), says('two', 'Nothing so far.'));
  expect(store.lastWords(session)).toBe('Nothing so far.');
  expect(store.lastWords(session, 'one')).toBe('Blue?');
  expect(store.lastWords(session, 'three')).toBeUndefined();
});
