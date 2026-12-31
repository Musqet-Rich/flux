import type { EntryKind } from '@flux/protocol';
import { afterEach, expect, test } from 'vitest';

import { entryOfEach } from '../../test/entry-of-each.ts';
import type { LogStore } from '../log/log-store.ts';
import { logs } from '../log/test/logs.ts';
import { random } from '../log/test/random.ts';
import { keptRows } from './kept-rows.ts';
import { sessionRows } from './session-rows.ts';

const me = logs.boxId('me');
const session = logs.session('me');

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

// Whether an entry of a kind can change the row of its session. By its type this names every kind.
const changesRow: Record<EntryKind, boolean> = {
  'session.created': true,
  'session.owner': true,
  'session.state': true,
  'session.mark': true,
  'session.deleted': true,
  queue: true,
  'msg.user': true,
  'msg.agent': true,
  'msg.file': false,
  'turn.ended': true,
  choices: false,
  note: true,
  visual: true,
  report: true,
  notes: false,
  setting: false,
  'box.info': false,
  'box.update': false,
  'push.key': false,
  'push.target': false,
  command: false,
  'command.result': false,
  account: false,
  'account.state': false,
  'account.using': false,
};

interface One {
  store: LogStore;
  setTime: (time: number) => void;
  write: (kind: EntryKind, term?: number) => void;
}

// A box with a session that needs somebody and has reported, so that its row has all that it can have.
const oneSession = (seed: number): One => {
  const world = logs.world();
  closers.push(world.close);
  let time = 1000;
  const store = world.open({ now: () => time });
  const about = { dice: random(seed), session, box: me, next: entryOfEach.names() };
  const write: One['write'] = (kind, term = 1) => {
    store.append([entryOfEach.draft(kind, { ...about, term })]);
  };
  const created = { agent: 'x', title: 'One', reportsTo: 'director', message: { text: 'x' } };
  store.append([{ kind: 'session.created', session, body: created }]);
  const turn = { id: 't1', openedBy: 'message' };
  const state = { run: 'needs_you', why: 'question', doing: 'none', turn };
  const report = { id: 'r', turn: 't1', kind: 'question', needs: 'operator', status: 'Said' };
  store.append([
    { kind: 'msg.agent', session, term: 1, body: { turn: 't1', text: 'Shall I?' } },
    { kind: 'report', session, term: 1, body: report },
    { kind: 'session.state', session, term: 1, body: state },
  ]);
  return {
    store,
    write,
    setTime: (next) => {
      time = next;
    },
  };
};

test('the row of the session that these tests write in has a question and a report', () => {
  const [row] = keptRows(oneSession(1).store).all();
  expect(row).toMatchObject({ asks: 'Shall I?', reportStatus: 'Said' });
});

const eachKind = (Object.entries(changesRow) as [EntryKind, boolean][]).map(([kind, changes]) => ({
  kind,
  changes,
  term: kind === 'session.owner' ? 2 : 1,
}));

test.each(eachKind)(
  'the kept row is right after an entry of the kind $kind',
  ({ kind, changes, term }) => {
    const { store, setTime, write } = oneSession(7);
    const rows = keptRows(store);
    const seen = new Set([JSON.stringify(rows.all())]);
    for (let count = 1; count <= 25; count += 1) {
      setTime(5000 * count);
      write(kind, term);
      expect(rows.all()).toEqual(sessionRows(store));
      seen.add(JSON.stringify(rows.all()));
    }
    expect(store.odd().senseless).toBe(0);
    expect(seen.size > 1).toBe(changes);
  },
);

test('a row is read again only if something was written about its session', () => {
  const { store, write } = oneSession(1);
  const other = logs.session('me', 's2');
  const created = { agent: 'x', title: 'Other', message: { text: 'x' } };
  store.append([{ kind: 'session.created', session: other, body: created }]);
  const read: string[] = [];
  const watched: LogStore = {
    ...store,
    activity: (of) => {
      read.push(of);
      return store.activity(of);
    },
  };
  const rows = keptRows(watched);
  rows.all();
  expect(read.splice(0)).toEqual([session, other]);
  write('setting');
  write('command');
  rows.all();
  expect(read).toEqual([]);
  write('msg.agent');
  rows.all();
  rows.all();
  expect(read).toEqual([session]);
});

test('whoever hears of a change finds it in the rows', () => {
  const { store, write } = oneSession(1);
  const rows = keptRows(store);
  rows.all();
  const heard: unknown[] = [];
  store.watch(() => {
    heard.push(rows.all());
  });
  write('msg.agent');
  expect(heard).toEqual([sessionRows(store)]);
});

test('of many that changed each is given as it is now', () => {
  const { store, write } = oneSession(1);
  const body = { agent: 'x', title: 'One of many', message: { text: 'x' } };
  const many = Array.from({ length: 30 }, (_, at) => logs.session('me', `many${String(at)}`));
  store.append(many.map((one) => ({ kind: 'session.created', session: one, body })));
  const rows = keptRows(store);
  rows.all();
  write('session.mark');
  const asked = new Set([session, ...many.slice(0, 25)]);
  const wanted = sessionRows(store).filter((row) => asked.has(row.session));
  expect(rows.changed(asked, 1000)).toEqual(wanted);
  expect(rows.changed(new Set([session]), 1000)).toEqual(sessionRows(store, session));
});

test('what a step that was undone leaves behind does no harm', () => {
  const { store, write } = oneSession(1);
  const rows = keptRows(store);
  rows.all();
  const text = { kind: 'msg.agent', session, term: 1, body: { turn: 't', text: 'x' } } as const;
  expect(() => store.append([text, { ...text, body: { turn: 7 } }])).toThrow('msg.agent');
  expect(rows.all()).toEqual(sessionRows(store));
  write('msg.agent');
  expect(rows.all()).toEqual(sessionRows(store));
});

test('damage that is met in the middle of a list is seen the next time in a row that was read before it', () => {
  const world = logs.world();
  closers.push(world.close);
  const store = world.open();
  const [first, last] = [logs.session('me', 's1'), logs.session('me', 's2')];
  const body = { agent: 'x', title: 'One', message: { text: 'x' } };
  const waits = {
    id: 'm',
    from: 'operator',
    mode: 'queue',
    status: 'waiting',
    message: body.message,
  };
  store.append([
    { kind: 'session.created', session: first, body },
    { kind: 'queue', session: first, term: 1, body: waits },
    { kind: 'session.created', session: last, body },
    { kind: 'msg.agent', session: last, term: 1, body: { turn: 't', text: 'x' } },
  ]);
  // What waits is only counted, so the first of the two is not noticed by itself.
  logs.edit(world.folder, "UPDATE entries SET text = '{' WHERE seq IN (2, 4)");
  const rows = keptRows(store);
  expect(rows.all()[0]?.queued).toBe(1);
  expect(rows.all()[0]?.queued).toBe(0);
  expect(rows.all()).toEqual(sessionRows(store));
});

test('an entry about something else that tells which log of a box is the older one is heard of', () => {
  const { store } = oneSession(1);
  const theirs = logs.session('other');
  const [first, second] = [logs.writer('other', 'run1'), logs.writer('other', 'run2')];
  const body = { agent: 'x', title: 'Theirs', message: { text: 'x' } };
  const state = { run: 'finished', doing: 'none' };
  logs.give(
    store,
    second.text('session.created', body, { session: theirs, stamp: 3 }),
    second.text('session.state', state, { session: theirs, term: 1, stamp: 4 }),
  );
  const position = { log: first.log, seq: 1 };
  const owner = { box: me, how: 'taken', position };
  store.append([{ kind: 'session.owner', session: theirs, term: 2, body: owner }]);
  const rows = keptRows(store);
  expect(rows.all()[1]?.state).toMatchObject(state);
  // It was cut off in the first log, so nothing in the second one counts.
  logs.give(store, first.text('box.info', { version: '3.0.0', features: [] }, { stamp: 1 }));
  expect(rows.all()[1]?.state).toBeNull();
  expect(rows.all()).toEqual(sessionRows(store));
});
