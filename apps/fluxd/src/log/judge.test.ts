// @full-writes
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
const inSession = { session, term: 1 };
const setting = (by: Writer, value: string, stamp: number): string =>
  by.text('setting', { name: 'send', value }, { stamp });
const state = (by: Writer, folder: string, term: number, stamp: number, of = session): string =>
  by.text(
    'session.state',
    { run: 'finished', doing: 'none', folder },
    { session: of, term, stamp },
  );
const sendValue = (): unknown => store.values('setting')[0]?.body.value;
const countingResults = (): unknown[] =>
  logs
    .table(world.folder, 'd_facts')
    .filter((row) => row['kind'] === 'command.result' && row['counts'] === 1)
    .map((row) => row['command']);
// The stamp this box would give, with its clock at 0.
const nextStamp = (): number | undefined => {
  store.close();
  store = world.open({ now: () => 0 });
  return store.append([{ kind: 'account.using', body: { account: null } }])[0]?.stamp;
};

test('a limited member counts for itself and the sessions opened on it, and for nothing else', () => {
  const l = logs.writer('limited');
  const own = logs.session('limited');
  const info = { version: '3', features: [] };
  logs.give(store, l.text('box.info', info), state(l, '/own', 1, 2, own));
  logs.give(store, l.text('notes', { text: 'x' }, { session: own, term: 1 }));
  logs.give(store, l.text('session.mark', { name: 'title', value: 'x' }, { session: own }));
  logs.give(store, l.text('session.deleted', { deleted: true }, { session: own }));
  logs.give(store, setting(l, 'queue', 9), state(l, '/not its own', 1, 99));
  logs.give(
    store,
    l.text(
      'session.owner',
      { box: logs.limited, how: 'taken', position: { log: l.log, seq: 1 } },
      { session, term: 2 },
    ),
  );
  expect(store.values('box.info')).toHaveLength(1);
  expect(store.values('session.state')).toMatchObject([{ session: own }]);
  for (const kind of [
    'notes',
    'session.mark',
    'session.deleted',
    'setting',
    'session.owner',
  ] as const)
    expect(store.values(kind)).toEqual([]);
  // Nor is it seen in a session that is not its own.
  logs.give(store, l.text('note', { text: 'hello' }, inSession), l.text('poll', {}, inSession));
  expect(store.page({ session, seen: {} })).toEqual({
    entries: [],
    beside: [],
    queue: [],
    seen: {},
    older: false,
  });
});

test('a limited member opens no session in the name of another box', () => {
  const created = { agent: 'x', title: 't', message: { text: 'hi' } };
  const l = logs.writer('limited');
  logs.give(store, l.text('session.created', created, { session }));
  expect(store.values('session.created')).toEqual([]);
  logs.give(store, l.text('session.created', created, { session: logs.session('limited') }));
  expect(store.values('session.created')).toHaveLength(1);
});

test('what a limited member may not write never counts, whoever takes its session', () => {
  const [b, l] = [logs.writer('b'), logs.writer('limited')];
  const own = logs.session('limited');
  logs.give(store, l.text('notes', { text: 'x' }, { session: own, term: 1 }));
  const position = { log: l.log, seq: 1 };
  const taken = { box: logs.boxId('b'), how: 'taken', position };
  logs.give(store, b.text('session.owner', taken, { session: own, term: 2 }));
  expect(store.values('notes')).toEqual([]);
});

test('a version that does not count is not carried over', () => {
  const theirs = { name: 'send', value: 'queue', later: 1 };
  logs.give(store, logs.writer('limited').text('setting', theirs, { stamp: 9999 }));
  const [next] = store.append([{ kind: 'setting', body: { name: 'send', value: 'steer' } }]);
  expect(next?.body).toEqual({ name: 'send', value: 'steer' });
});

test('the stamps of a limited member raise nobody else', () => {
  logs.give(
    store,
    logs.writer('limited').text('box.info', { version: '3', features: [] }, { stamp: 500 }),
  );
  expect(nextStamp()).toBe(1);
});

test('the result of a limited member counts only if the command was for it, whichever came first', () => {
  const [a, l] = [logs.writer('a'), logs.writer('limited')];
  const command = (id: string, to: string, stamp: number): string =>
    a.text(
      'command',
      { id, to, name: 'stop', args: {}, by: `app:${logs.boxId('app')}`, until: 9 },
      { stamp },
    );
  const result = (id: string): string => l.text('command.result', { id, state: 'done' });
  logs.give(store, command('1', logs.limited, 10), command('2', logs.boxId('b'), 20));
  logs.give(store, result('1'), result('2'), result('3'), result('4'), result('5'));
  logs.give(store, command('3', logs.session('limited'), 30), command('4', session, 40));
  // A second command under one id says nothing, unless it turns out to be the first.
  logs.give(store, command('1', logs.boxId('b'), 50), command('2', logs.limited, 5));
  expect(countingResults()).toEqual(['1', '2', '3']);
});

test('when a member turns out to be limited, all it wrote is judged again', () => {
  const full = new Set(['me', 'a', 'b'].map((name) => logs.boxId(name)));
  store.close();
  store = world.open({ isFull: (box) => full.has(box) });
  logs.give(store, setting(logs.writer('a'), 'queue', 1), setting(logs.writer('b'), 'steer', 2));
  expect(sendValue()).toBe('steer');
  full.delete(logs.boxId('b'));
  store.membersChanged();
  expect(sendValue()).toBe('queue');
  // Also if it was found out while the store was closed.
  store.close();
  full.add(logs.boxId('b'));
  store = world.open({ isFull: (box) => full.has(box) });
  expect(sendValue()).toBe('steer');
});
