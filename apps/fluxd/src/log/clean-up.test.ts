// @full-writes
import { entry } from '@flux/protocol';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

const day = 24 * 60 * 60 * 1000;
const session = logs.session('a');
const other = logs.session('a', 's2');

let world: LogWorld;
let now: number;
let store: LogStore;
const reopen = (version = '3.0.0'): void => {
  store.close();
  store = world.open({ version, now: () => now });
};
beforeEach(() => {
  world = logs.world();
  now = 100 * day;
  store = world.open({ now: () => now });
});
afterEach(() => {
  world.close();
});

const say = (by: Writer, text: string, stamp: number, of = session): string =>
  by.text('msg.agent', { turn: 't', text }, { session: of, term: 1, stamp });
const deleted = (by: Writer, yes: boolean, time: number, stamp: number): string =>
  by.text('session.deleted', { deleted: yes }, { session, time, stamp });
const state = (by: Writer, folder: string, stamp: number, of = session): string =>
  by.text(
    'session.state',
    { run: 'finished', doing: 'none', folder },
    { session: of, term: 1, stamp },
  );
const everything = (): unknown =>
  ['d_facts', 'd_in_force', 'd_owners', 'd_commands', 'd_writers', 'd_about'].map((name) =>
    logs.table(world.folder, name),
  );
const expectSameAfterRebuild = (): void => {
  const before = everything();
  reopen('3.0.1');
  expect(everything()).toEqual(before);
};
const texts = (by: Writer): string[] => store.after(by.log, 0);

test('a deleted session goes after 7 days, not a moment before', () => {
  const a = logs.writer('a');
  logs.give(store, say(a, 'x', 1), deleted(a, true, 100 * day, 2));
  now = 107 * day - 1;
  expect(store.toErase()).toEqual([]);
  expect(store.erase(session)).toBe(false);
  expect(store.last(a.log)).toBe(2);
  expect(texts(a)[0]).toContain('msg.agent');
  now = 107 * day;
  expect(store.toErase()).toEqual([session]);
  expect(store.erase(session)).toBe(true);
  expect(store.toErase()).toEqual([]);
});

test('its words become holes, and what it used and that it is deleted stay', () => {
  const a = logs.writer('a');
  const ended = a.text(
    'turn.ended',
    { turn: 't', how: 'done', read: [] },
    { session, term: 1, stamp: 9 },
  );
  const rest = [
    say(a, 'not this one', 3, other),
    a.text('setting', { name: 'send', value: 'queue' }),
  ];
  const later = a.text('poll', { text: 'secret' }, { session, stamp: 6 });
  const [mark, gone] = [
    a.text('session.mark', { name: 'title', value: 'secret' }, { session, stamp: 7 }),
    deleted(a, true, 1, 8),
  ];
  logs.give(store, ended, ...rest, later, mark, gone, state(a, '/secret', 10));
  expect(store.erase(session)).toBe(true);
  expect(texts(a)).toEqual([
    ended,
    ...rest,
    entry.writeHole(a.log, 4),
    entry.writeHole(a.log, 5),
    gone,
    entry.writeHole(a.log, 7),
  ]);
  expect(store.last(a.log)).toBe(7);
  expect(store.values('session.mark')).toEqual([]);
  expect(store.values('session.state', session)).toEqual([]);
  expect(store.values('session.deleted')).toHaveLength(1);
  expect(JSON.stringify(logs.table(world.folder, 'entries'))).not.toContain('secret');
  expectSameAfterRebuild();
});

const command = (by: Writer, id: string, to: string, args: object = {}): string =>
  by.text('command', { id, to, name: 'x', args, by: `app:${logs.boxId('app')}`, until: 9 });
const result = (by: Writer, id: string, more: object = {}): string =>
  by.text('command.result', { id, state: 'done', ...more });
const holesIn = (by: Writer): number[] =>
  texts(by).flatMap((text, at) => (text === entry.writeHole(by.log, at + 1) ? [at + 1] : []));

test('the commands to it, the one that opened it, and their results go as well', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, command(b, 'sent', session, { message: 'secret' }), result(a, 'sent'));
  logs.give(store, command(b, 'open', logs.boxId('a'), { title: 'secret' }));
  const opened = result(a, 'open', { answer: { session } });
  logs.give(store, opened, command(b, 'take', logs.boxId('b'), { session, term: 1 }));
  logs.give(store, command(b, 'other', other), command(b, 'box', logs.boxId('a')));
  logs.give(store, result(a, 'other'), result(a, 'box', { answer: { session: other } }));
  logs.give(store, deleted(b, true, 1, 9));
  expect(store.toErase()).toEqual([session]);
  store.erase(session);
  expect([holesIn(a), holesIn(b)]).toEqual([[1], [1, 2, 3]]);
  expect(texts(a)[1]).toBe(opened);
  expect(store.toErase()).toEqual([]);
  expectSameAfterRebuild();

  // A second copy, as another box accepted it too.
  const late = logs.writer('c');
  logs.give(store, command(late, 'open', logs.boxId('a'), { title: 'secret' }));
  expect(store.toErase()).toEqual([session]);
  store.erase(session);
  expect(holesIn(late)).toEqual([1]);
  expectSameAfterRebuild();
});

test('a limited member cannot have the commands of others erased', () => {
  const [a, limited] = [logs.writer('a'), logs.writer('limited')];
  const its = logs.session('limited');
  logs.give(store, command(a, 'theirs', logs.boxId('a')), command(a, 'its', logs.limited));
  for (const id of ['theirs', 'its']) {
    logs.give(store, result(limited, id, { answer: { session: its } }));
  }
  logs.give(store, a.text('session.deleted', { deleted: true }, { session: its, time: 1 }));
  store.erase(its);
  expect([holesIn(a), holesIn(limited)]).toEqual([[2], []]);
  expectSameAfterRebuild();
});

test('a command to nowhere sensible, or with odd arguments, changes nothing', () => {
  const a = logs.writer('a');
  const odd = [null, 5, 'x', { session: 5 }, { session: { toString: 1 } }].map((args, at) =>
    command(a, `c${at}`, logs.boxId('a'), args as object),
  );
  logs.give(store, ...odd, deleted(a, true, 1, 9));
  expect(store.toErase()).toEqual([]);
});

test('one that was brought back is not erased', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, say(a, 'x', 1), deleted(a, true, 1, 2), deleted(b, false, 2, 3));
  expect(store.toErase()).toEqual([]);
  expect(store.erase(session)).toBe(false);
});

test('the clock of the box that deleted it is corrected', () => {
  const b = logs.writer('b');
  // Its clock is two days ahead.
  store.met(logs.boxId('b'), now + 2 * day);
  logs.give(store, say(b, 'x', 1), deleted(b, true, now + 2 * day, 2));
  now += 7 * day - 1;
  expect(store.toErase()).toEqual([]);
  now += 1;
  expect(store.toErase()).toEqual([session]);
});

test('entries that arrive afterwards make it due again', () => {
  const [a, late] = [logs.writer('a', 'x'), logs.writer('a', 'y')];
  logs.give(store, say(a, 'x', 1), deleted(a, true, 1, 2));
  store.erase(session);
  logs.give(store, say(late, 'secret', 3));
  expect(store.toErase()).toEqual([session]);
  store.erase(session);
  expect(holesIn(late)).toEqual([1]);
  expectSameAfterRebuild();
});

test('what a deleted session leaves behind changes nothing in the others', () => {
  // `x` begins with the deleted session. Which log of the box is older is told by how each begins.
  const [x, y, b] = [logs.writer('a', 'x'), logs.writer('a', 'y'), logs.writer('b')];
  const taken = { box: logs.boxId('b'), how: 'taken', position: { log: x.log, seq: 2 } };
  logs.give(store, say(x, 'gone', 10), state(x, '/position', 20, other), deleted(x, true, 1, 21));
  logs.give(store, state(y, '/late', 40, other));
  logs.give(store, b.text('session.owner', taken, { session: other, term: 2, stamp: 60 }));
  logs.give(store, b.text('session.owner', taken, { session, term: 2, stamp: 61 }));
  store.erase(session);
  expect(store.values('session.state', other)[0]?.body.folder).toBe('/position');
  expectSameAfterRebuild();
});

test('if the beginning of a log goes, what that says of other sessions is judged again', () => {
  // A box put back to a backup: the stamps of its two logs overlap. It takes a log that begins with
  // something that can go; `box.info` cannot.
  const [x, y, b] = [logs.writer('a', 'x'), logs.writer('a', 'y'), logs.writer('b')];
  const taken = { box: logs.boxId('b'), how: 'taken', position: { log: y.log, seq: 1 } };
  logs.give(store, say(x, 'gone', 10), state(x, '/x', 100, other));
  logs.give(store, state(y, '/y', 50, other), deleted(b, true, 1, 200));
  logs.give(store, b.text('session.owner', taken, { session: other, term: 2, stamp: 210 }));
  expect(store.values('session.state', other)[0]?.body.folder).toBe('/x');
  store.erase(session);
  expect(store.values('session.state', other)[0]?.body.folder).toBe('/y');
  expectSameAfterRebuild();
});

test('nor in a session that was cut off in that log', () => {
  const [x, y, b] = [logs.writer('a', 'x'), logs.writer('a', 'y'), logs.writer('b')];
  const taken = { box: logs.boxId('b'), how: 'taken', position: { log: x.log, seq: 2 } };
  logs.give(store, say(x, 'gone', 10), x.text('later', {}, { stamp: 100 }));
  logs.give(store, state(y, '/y', 50, other), deleted(b, true, 1, 200));
  logs.give(store, b.text('session.owner', taken, { session: other, term: 2, stamp: 210 }));
  expect(store.values('session.state', other)).toEqual([]);
  store.erase(session);
  expect(store.values('session.state', other)[0]?.body.folder).toBe('/y');
  expectSameAfterRebuild();
});

test('a later owner’s usage stays, and a box of which nothing else is left is forgotten', () => {
  const [a, b, c] = [logs.writer('a'), logs.writer('b'), logs.writer('c')];
  const taken = { box: logs.boxId('b'), how: 'taken', position: { log: a.log, seq: 1 } };
  const ended = { turn: 't', how: 'done', read: [] };
  logs.give(store, say(a, 'x', 1), deleted(a, true, 1, 2), say(c, 'x', 3));
  // It stays, so the log begins as before.
  logs.give(store, b.text('box.info', { version: '3', features: [] }));
  logs.give(store, b.text('session.owner', taken, { session, term: 2, stamp: 4 }));
  logs.give(store, b.text('turn.ended', ended, { session, term: 2, stamp: 5 }));
  store.erase(session);
  expect(texts(b)[2]).toContain('turn.ended');
  expect(logs.table(world.folder, 'd_writers').map(({ box }) => box)).not.toContain(
    logs.boxId('c'),
  );
  expectSameAfterRebuild();
});

test('a box that joins takes only the entries of its sessions with it', () => {
  store.append([
    { kind: 'setting', body: { name: 'send', value: 'queue' } },
    { kind: 'note', session: logs.session('me'), term: 1, body: { text: 'n' } },
  ]);
  const [a, kept] = [logs.writer('me', 'old'), logs.writer('me', 'older')];
  const strange = `{"gone":true,"why":"later","seq":1,"log":"${kept.log}"}`;
  logs.give(store, a.text('account.using', { account: null }), a.text('later', {}), strange);
  const [, note] = store.after(store.log, 0);
  store.keepSessionsOnly();
  expect(store.after(store.log, 0)).toEqual([entry.writeHole(store.log, 1), note]);
  expect(texts(a)).toEqual([entry.writeHole(a.log, 1), entry.writeHole(a.log, 2)]);
  // A hole stays as it came.
  expect(store.after(kept.log, 0)).toEqual([strange]);
  expect(store.values('setting')).toEqual([]);
  expect(store.append([{ kind: 'setting', body: { name: 'send', value: 'steer' } }])).toMatchObject(
    [{ seq: 3 }],
  );
  expectSameAfterRebuild();
});

test('a box that joins takes nothing damaged with it either', () => {
  const a = logs.writer('me', 'old');
  logs.give(store, say(a, 'x', 1, logs.session('me')), say(a, 'y', 2, logs.session('me')));
  logs.edit(world.folder, 'UPDATE entries SET text = substr(text, 1, 9) WHERE seq = 1');
  reopen('3.0.1');
  store.keepSessionsOnly();
  expect(texts(a)[0]).toBe(entry.writeHole(a.log, 1));
  expect(store.odd()).toEqual({ senseless: 0, damaged: 0, lost: 1 });
});

test('a damaged entry of an erased session is erased as soon as somebody brings it back', () => {
  const a = logs.writer('a');
  const [first, second] = [say(a, 'x', 1), say(a, 'secret', 2)];
  logs.give(store, first, second, deleted(a, true, 1, 3));
  logs.edit(world.folder, "UPDATE entries SET text = '{' WHERE seq = 2");
  expect(texts(a)).toEqual([first]);
  expect(store.whole(a.log)).toBe(1);
  store.erase(session);
  expect([store.whole(a.log), store.odd().damaged]).toEqual([1, 1]);
  expect(store.toErase()).toEqual([]);
  expect(store.take([second])).toEqual(['taken']);
  expect(store.toErase()).toEqual([session]);
  store.erase(session);
  expect(holesIn(a)).toEqual([1, 2]);
});

test('nor by a command of its own with the id of another', () => {
  const [a, limited] = [logs.writer('a'), logs.writer('limited')];
  const its = logs.session('limited');
  logs.give(store, command(a, 'theirs', logs.boxId('b')), command(limited, 'theirs', its));
  logs.give(store, a.text('session.deleted', { deleted: true }, { session: its, time: 1 }));
  store.erase(its);
  // Its own goes, whether or not it counted.
  expect([holesIn(a), holesIn(limited)]).toEqual([[], [1]]);
  expectSameAfterRebuild();
});
