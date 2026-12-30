import type { Requests } from '@flux/protocol';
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

const day = 24 * 60 * 60 * 1000;
const session = logs.session('a');
const [builder, other] = [logs.session('b'), logs.session('b', 's2')];

type Page = Requests['session.page']['result'];
const page = (asked: object = {}): Page => {
  const answer = store.page({ session, seen: {}, ...asked });
  if (typeof answer === 'string') throw new TypeError(answer);
  return answer;
};
const besideOf = (asked?: object): string[] => page(asked).beside ?? [];
const queueOf = (): string[] => page().queue ?? [];
// By their ids, as one of each is enough to tell them apart.
const besides = (asked?: object): string[] =>
  logs
    .bodies(besideOf(asked))
    .map((body) => Object.assign({ state: '' }, body) as { id: string; state: string })
    .map(({ id, state }) => (state === '' ? id : `${id} ${state}`));

const own = { session, term: 1 };
const say = (by: Writer, stamp: number, text = 'Hello'): string =>
  by.text('msg.agent', { turn: 't', text }, { ...own, stamp });
const report = (by: Writer, id: string, of = builder, status = 'Done.'): string =>
  by.text('report', { id, kind: 'done', needs: 'manager', status }, { session: of, term: 1 });
interface Wake {
  id: string;
  stamp: number;
  reports: string[];
  what?: string;
}
const item = (by: Writer, { id, stamp, reports, what = 'wake' }: Wake): string =>
  by.text(
    'queue',
    {
      id,
      from: 'flux',
      what,
      mode: 'queue',
      status: 'given',
      turn: id,
      reports: reports.map((one) => ({ id: one })),
    },
    { ...own, stamp },
  );
const told = (by: Writer, id: string, stamp: number, from = 'flux'): string =>
  by.text('msg.user', { id, from, turn: id, text: 'Reports' }, { ...own, stamp });
const wake = (by: Writer, one: Wake): string[] => [item(by, one), told(by, one.id, one.stamp + 1)];
const command = (by: Writer, id: string, name: string, stamp: number, to = session): string => {
  const body = { id, to, name, args: { turn: 't' }, by: `app:${logs.boxId('phone')}`, until: 5000 };
  return by.text('command', body, { stamp });
};
const result = (by: Writer, id: string, state: string, stamp: number): string =>
  by.text('command.result', { id, state }, { stamp });

test('the reports that its wakes name are beside a page, the newest wake first, each once', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(
    store,
    report(b, 'r1'),
    report(b, 'r2', other),
    report(b, 'r3'),
    report(b, 'not-named'),
    ...wake(a, { id: 'w1', stamp: 10, reports: ['r1', 'r2'] }),
    ...wake(a, { id: 'w2', stamp: 20, reports: ['r3', 'r1', 'gone'] }),
    item(a, { id: 'read', stamp: 30, reports: ['not-named'], what: 'reports_read' }),
  );
  expect(besides()).toEqual(['r3', 'r1', 'r2']);
  // They are not in it, and do not change what it holds.
  expect(page()).toMatchObject({ seen: { [a.log]: 5 }, older: false });
  expect(page().entries).toHaveLength(5);
  expect(page()).not.toHaveProperty('besideCut');
  expect(page().beside?.[2]).toContain(`"session":"${other}"`);
});

test('a report in its version in force, and none of a session that was erased', () => {
  store.close();
  store = world.open({ now: () => 8 * day });
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(
    store,
    report(b, 'r1'),
    report(b, 'r1', builder, 'Better.'),
    report(b, 'r2', other),
    ...wake(a, { id: 'w1', stamp: 10, reports: ['r1', 'r2'] }),
  );
  expect(logs.bodies(besideOf())).toMatchObject([{ status: 'Better.' }, { id: 'r2' }]);
  const gone = { session: builder, time: 5 };
  logs.give(store, b.text('session.deleted', { deleted: true }, gone));
  // It can still be brought back, and the wake has its words anyway.
  expect(besides()).toEqual(['r1', 'r2']);
  expect(store.erase(builder)).toBe(true);
  expect(besides()).toEqual(['r2']);
});

test('a page that begins with a wake has what the queue says of it, and its reports', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(
    store,
    report(b, 'r1'),
    say(a, 1),
    ...wake(a, { id: 'w1', stamp: 10, reports: ['r1'] }),
    ...Array.from({ length: 49 }, (_one, at) => say(a, 20 + at)),
  );
  expect(page()).toMatchObject({ older: true });
  expect(page().entries).toHaveLength(50);
  expect(besides()).toEqual(['w1', 'r1']);
  const { log } = a;
  // The page before has it in its place, and so the reports too.
  expect(besides({ before: { log, seq: 3 }, seen: { [log]: 52 } })).toEqual(['r1']);
});

test('an order that is only to be known says so beside a page that begins with it, and live', () => {
  const a = logs.writer('a');
  const from = `session:${other}`;
  const order = (id: string, status: string, stamp: number): string =>
    a.text('queue', { id, from, mode: 'queue', status, onlyToKnow: true }, { ...own, stamp });
  logs.give(
    store,
    say(a, 1),
    order('known', 'given', 10),
    told(a, 'known', 11, from),
    ...Array.from({ length: 49 }, (_one, at) => say(a, 20 + at)),
    order('waits', 'waiting', 80),
  );
  expect(logs.bodies(besideOf())).toMatchObject([{ id: 'known', onlyToKnow: true }]);
  expect(logs.bodies(queueOf())).toMatchObject([{ id: 'waits', onlyToKnow: true }]);
  const live = store.shown(a.log, 0).filter(({ kind }) => kind === 'queue');
  expect(logs.bodies(live.map(({ text }) => text))).toMatchObject([
    { id: 'known', onlyToKnow: true },
    { id: 'waits', onlyToKnow: true },
  ]);
});

test('who stopped it or had it go on is beside it with the results, and no other command', () => {
  const [a, c] = [logs.writer('a'), logs.writer('c')];
  logs.give(
    store,
    say(a, 1),
    command(c, 'stop', 'session.stop', 10),
    result(a, 'stop', 'started', 11),
    result(a, 'stop', 'done', 12),
    command(c, 'go', 'session.continue', 20),
    command(c, 'now', 'queue.now', 30),
    result(a, 'now', 'refused', 31),
    command(c, 'send', 'session.send', 40),
    command(c, 'edit', 'queue.edit', 50),
    command(c, 'elsewhere', 'session.stop', 60, builder),
  );
  expect(besides()).toEqual(['now', 'now refused', 'go', 'stop', 'stop started', 'stop done']);
});

test('each older page has the commands of its own time, and all of them together have each', () => {
  const a = logs.writer('a');
  logs.give(
    store,
    command(a, 'first', 'session.stop', 1),
    ...Array.from({ length: 50 }, (_one, at) => say(a, 10 + at)),
    command(a, 'middle', 'session.stop', 65),
    ...Array.from({ length: 50 }, (_one, at) => say(a, 70 + at)),
    command(a, 'last', 'session.stop', 200),
  );
  expect(besides()).toEqual(['last']);
  const { log } = a;
  const seen = { [log]: 103 };
  const middle = { before: { log, seq: 53 }, seen };
  expect(page(middle)).toMatchObject({ older: false });
  expect(besides(middle)).toEqual(['middle', 'first']);
  // Nothing is lost between two pages that are cut elsewhere.
  expect(besides({ before: { log, seq: 40 }, seen })).toEqual(['first']);
});

test('a command at the very stamp where a page begins is beside one page, and only one', () => {
  const [a, c] = [logs.writer('a'), logs.writer('c')];
  logs.give(
    store,
    ...Array.from({ length: 51 }, (_one, at) => say(a, 10 + at)),
    command(c, 'edge', 'session.stop', 11),
  );
  const { log } = a;
  expect(page().entries[0]).toContain('"stamp":11');
  expect(besides()).toEqual(['edge']);
  expect(besides({ before: { log, seq: 2 }, seen: { [log]: 51 } })).toEqual([]);
});

test('of what is new since, only new commands, and older ones with a new result', () => {
  const a = logs.writer('a');
  logs.give(
    store,
    say(a, 1),
    command(a, 'old', 'session.stop', 2),
    result(a, 'old', 'done', 3),
    command(a, 'open', 'session.stop', 4),
  );
  const seen = { [a.log]: 4 };
  expect(besides({ seen, newer: true })).toEqual([]);
  logs.give(store, result(a, 'open', 'done', 5), command(a, 'new', 'session.continue', 6));
  expect(besides({ seen, newer: true })).toEqual(['new', 'open', 'open done']);
  // More than a page of new ones, so the app begins anew.
  logs.give(store, ...Array.from({ length: 51 }, (_one, at) => say(a, 10 + at)));
  expect(page({ seen, newer: true })).toMatchObject({ entries: [], older: true, beside: [] });
});

test('if not all has room, the oldest reports are left out, never an entry, and the page says so', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  const long = 'x'.repeat(200_000);
  logs.give(
    store,
    ...['r1', 'r2', 'r3'].map((id) => report(b, id, builder, long)),
    ...wake(a, { id: 'w1', stamp: 10, reports: ['r1'] }),
    ...wake(a, { id: 'w2', stamp: 20, reports: ['r2'] }),
    ...wake(a, { id: 'w3', stamp: 30, reports: ['r3'] }),
    command(a, 'stop', 'session.stop', 40),
  );
  expect(besides()).toEqual(['stop', 'r3', 'r2']);
  expect(page()).toMatchObject({ besideCut: true, older: false });
  expect(page().entries).toHaveLength(6);
});

test('live, the reports go before the wake that names them, and before no other entry', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, report(b, 'r1'), report(b, 'r2', other), say(a, 1));
  logs.give(store, ...wake(a, { id: 'w1', stamp: 10, reports: ['r1', 'r2'] }));
  const shown = store.shown(a.log, 0);
  expect(shown.map(({ kind }) => kind)).toEqual([
    'msg.agent',
    'report',
    'report',
    'queue',
    'msg.user',
  ]);
  expect(shown.map((one) => one.session)).toEqual([session, builder, other, session, session]);
});
