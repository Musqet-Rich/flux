// @full-writes
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { APP } from '../../test/box-log.ts';
import type { LogStore } from './log-store.ts';
import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

const [session, other] = [logs.session('a'), logs.session('a', 's2')];
const now = 1e12;

let world: LogWorld;
let store: LogStore;
let seen: { sessions: string[]; kinds: string[] }[];
let stop: () => void;
beforeEach(() => {
  world = logs.world();
  store = world.open({ now: () => now });
  seen = [];
  stop = store.watch(({ sessions, kinds }) => {
    seen.push({ sessions: [...sessions].toSorted(), kinds: [...kinds].toSorted() });
  });
});
afterEach(() => {
  world.close();
});

const at = { session, term: 1 };

test('each step that brings something is told once, with its sessions and kinds', () => {
  const a = logs.writer('a');
  const texts = [
    a.text('msg.agent', { turn: 't', text: 'x' }, at),
    a.text('note', { text: 'x' }, { ...at, session: other }),
    a.text('command.result', { id: 'x', state: 'done' }),
  ];
  logs.give(store, ...texts);
  expect(seen).toEqual([
    { sessions: [session, other], kinds: ['command.result', 'msg.agent', 'note'] },
  ]);
  store.append([{ kind: 'setting', body: { name: 'send', value: 'queue' } }]);
  expect(seen[1]).toEqual({ sessions: [], kinds: ['setting'] });
  // Nothing new.
  store.take(texts);
  expect(seen).toHaveLength(2);
  stop();
  logs.give(store, a.text('note', { text: 'x' }, at));
  expect(seen).toHaveLength(2);
});

test('it is stored when it is told, so whoever listens can read it', () => {
  const values = vi.fn<() => void>(() => {
    expect(store.values('setting')).toHaveLength(1);
  });
  store.watch(values);
  store.append([{ kind: 'setting', body: { name: 'send', value: 'queue' } }]);
  expect(values).toHaveBeenCalledOnce();
});

test('a session that reads differently for an entry of another is named too', () => {
  // How the two logs of a box begin tells which is older, and so where the old owner was cut off.
  const [x, y, b] = [logs.writer('a', 'x'), logs.writer('a', 'y'), logs.writer('b')];
  const taken = { box: logs.boxId('b'), how: 'taken', position: { log: y.log, seq: 1 } };
  logs.give(store, x.text('note', { text: 'x' }, { ...at, stamp: 100 }));
  logs.give(store, x.text('msg.agent', { turn: 't', text: 'x' }, { ...at, stamp: 101 }));
  logs.give(store, b.text('session.owner', taken, { session, term: 2, stamp: 210 }));
  seen.length = 0;
  logs.give(store, y.text('note', { text: 'x' }, { session: other, term: 1, stamp: 50 }));
  expect(seen).toEqual([{ sessions: [session, other], kinds: ['note'] }]);
});

test('erasing, and a member of another type, are told', () => {
  const a = logs.writer('a');
  logs.give(store, a.text('msg.agent', { turn: 't', text: 'x' }, at));
  logs.give(store, a.text('session.deleted', { deleted: true }, { session, time: 1 }));
  seen.length = 0;
  store.erase(session);
  expect(seen).toEqual([{ sessions: [session], kinds: [] }]);

  let isFull = true;
  store.close();
  store = world.open({ now: () => now, isFull: () => isFull });
  const sessions = vi.fn<(names: string[]) => void>();
  store.watch((change) => {
    sessions([...change.sessions]);
  });
  store.membersChanged();
  expect(sessions).not.toHaveBeenCalled();
  isFull = false;
  store.membersChanged();
  expect(sessions).toHaveBeenCalledWith([session]);
});

test('a session is named also if nothing of it is left, as its writer is a limited member now', () => {
  let isFull = true;
  store.close();
  store = world.open({ isFull: () => isFull });
  const theirs = logs.session('b');
  logs.give(store, logs.writer('a').text('note', { text: 'x' }, { session: theirs, term: 1 }));
  const sessions = vi.fn<(names: string[]) => void>();
  store.watch((change) => {
    sessions([...change.sessions]);
  });
  isFull = false;
  store.membersChanged();
  expect(store.page({ session: theirs, seen: {} })).toMatchObject({ entries: [] });
  expect(sessions).toHaveBeenCalledWith([theirs]);
});

test('if the clock of a box is not what it was taken for, its sessions are told', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, a.text('msg.agent', { turn: 't', text: 'x' }, { ...at, time: 5000 }));
  logs.give(store, b.text('note', { text: 'x' }, { ...at, session: other }));
  logs.give(store, a.text('setting', { name: 'send', value: 'queue' }));
  seen.length = 0;
  store.met(logs.boxId('a'), now + 3000);
  expect(store.activity(session).active).toBe(2000);
  expect(seen).toEqual([{ sessions: [session], kinds: [] }]);
  // As at each new connection.
  store.met(logs.boxId('a'), now + 3010);
  expect(seen).toHaveLength(1);
});

test('what was worked out at the start is not told, nor is a step without entries', () => {
  store.append([{ kind: 'note', session: logs.session('me'), term: 1, body: { text: 'x' } }]);
  store.close();
  store = world.open({ version: '3.0.1' });
  const kinds = vi.fn<(names: string[]) => void>();
  store.watch((change) => {
    kinds([...change.kinds]);
  });
  store.append([]);
  expect(kinds).not.toHaveBeenCalled();
  store.append([{ kind: 'setting', body: { name: 'send', value: 'queue' } }]);
  expect(kinds).toHaveBeenLastCalledWith(['setting']);
});

test('what a joining box leaves behind is told with all that stays', () => {
  const mine = logs.session('me');
  store.append([{ kind: 'note', session: mine, term: 1, body: { text: 'x' } }]);
  seen.length = 0;
  store.keepSessionsOnly();
  expect(seen).toEqual([{ sessions: [mine], kinds: ['note'] }]);
});

test('the logs that go on are named, also if the entry was not the first of its log', () => {
  const named: string[][] = [];
  store.watch(({ logs: those }) => {
    named.push([...those].toSorted());
  });
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, a.text('note', { text: 'x' }, at), b.text('note', { text: 'x' }, at));
  logs.give(store, a.text('note', { text: 'y' }, at));
  store.append([{ kind: 'setting', body: { name: 'send', value: 'queue' } }]);
  expect(named).toEqual([[a.log, b.log], [a.log], [store.log]]);
});

test('the commands and settings that came are named, and whether one of them is not plain', () => {
  const told: { commands: string[]; settings: string[]; isUnclear: boolean }[] = [];
  store.watch(({ commands, settings, isUnclear }) => {
    told.push({ commands: [...commands], settings: [...settings], isUnclear });
  });
  const a = logs.writer('a');
  const order = { id: 'x', to: session, name: 'session.continue', args: {}, by: `app:${APP}` };
  logs.give(store, a.text('command', { ...order, until: now }));
  logs.give(store, a.text('command.result', { id: 'x', state: 'done' }));
  store.append([{ kind: 'setting', body: { name: 'send', value: 'queue' } }]);
  // Another one with that id, and one that makes no sense.
  logs.give(store, logs.writer('b').text('command', { ...order, to: other, until: now }));
  logs.give(store, a.text('command.result', { id: 7 }));
  expect(told).toEqual([
    { commands: ['x'], settings: [], isUnclear: false },
    { commands: ['x'], settings: [], isUnclear: false },
    { commands: [], settings: ['send'], isUnclear: false },
    { commands: ['x'], settings: [], isUnclear: true },
    { commands: [], settings: [], isUnclear: true },
  ]);
});
