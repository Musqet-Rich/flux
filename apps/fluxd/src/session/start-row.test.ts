import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';
import type { LogStore } from '../log/log-store.ts';
import { TeamWakes } from '../team/team-wakes.ts';
import { sessionLog } from './session-log.ts';
import { StartRow } from './start-row.ts';

// Who stands in the row after a start or a limit, and from when each may begin.

const second = 1000;
const minute = 60 * second;
const path = (): undefined => {};
const work = [{ id: 'b', title: 'a server', since: 1 }];

interface RowWorld extends Omit<WakeWorld, 'row'> {
  readonly row: StartRow;
  // A session in this state for which an order waits.
  readonly waiting: (name: string, state?: Partial<SessionState>) => string;
  readonly mayBegin: (session: string) => boolean;
  // After how many seconds each may begin, looked at every second. Nothing if that was so at once.
  readonly held: (...sessions: readonly string[]) => (number | undefined)[];
}

const others = { canRun: (): boolean => true, isHere: (): boolean => false };

const rowWorld = async (
  around: (log: LogStore) => LogStore = (log) => log,
  runs: Partial<typeof others> = {},
): Promise<RowWorld> => {
  const world = await wakeWorld();
  const parts = { box: BOX, log: around(world.log), now: world.now };
  const wakes = new TeamWakes({ ...parts, attachments: { path }, patience: world.patience });
  const row = new StartRow({ ...parts, ...others, ...runs, wakes });
  const { add, state, item, now } = world;
  return {
    ...world,
    row,
    waiting: (name, its = {}) => {
      const session = add(name);
      state(session, its);
      const order = { from: `session:${BOX}-lead`, status: 'waiting' } as const;
      item(session, { id: `for-${session}`, ...order, message: { text: 'go' } });
      return session;
    },
    mayBegin: (session) => row.mayBegin(sessionLog(parts, session)),
    held: (...sessions) => {
      const from = now();
      const after = new Map<string, number>();
      for (let passed = 0; passed <= 90; passed += 1) {
        for (const one of sessions) {
          if (row.isHeld(one)) after.set(one, (now() - from) / second + 1);
        }
        world.pass(second);
      }
      world.pass(from - now());
      return sessions.map((one) => after.get(one));
    },
  };
};

const unreadable =
  (broken: string) =>
  (log: LogStore): LogStore => ({
    ...log,
    values: (kind, session) => {
      if (session === broken) throw new TypeError('made up');
      return log.values(kind, session);
    },
  });

const letters = 'abcdefghijklmnopqrstuvwxy'.split('');

test('they go by their ids, five seconds apart, and the first at once', async () => {
  const { row, waiting, held } = await rowWorld();
  const [c, a, b] = [waiting('c'), waiting('a'), waiting('b')];
  row.started();
  expect(held(a, b, c)).toEqual([undefined, 5, 10]);
});

test.each([
  [13, 60, 5],
  [25, 60, 3],
])('of %i the last goes after %i seconds', async (count, last, next) => {
  const { row, waiting, held } = await rowWorld();
  const all = letters.slice(0, count).map((name) => waiting(name));
  row.started();
  const after = held(...all);
  expect(after.at(-1)).toBe(last);
  expect(after[1]).toBe(next);
});

test('only those that have something to begin stand in it', async () => {
  const { row, waiting, held, add, state, report, ended, write, erase, item } = await rowWorld();
  const names = {
    rest: 'a rest',
    stop: 'b stop',
    gone: 'c gone',
    asks: 'd asks',
    keeps: 'e keeps',
  };
  const rest = add(names.rest);
  state(rest);
  const stopping = add(names.stop);
  state(stopping, { doing: 'stop', turn: { id: 't', openedBy: 'message' } });
  const gone = waiting(names.gone);
  erase(gone);
  const asks = add(names.asks);
  state(asks, { run: 'needs_you', why: 'question', background: work });
  const keeps = add(names.keeps);
  state(keeps);
  item(keeps, { id: 'held', from: 'operator', status: 'held', message: { text: 'later' } });
  const cut = add('m cut');
  state(cut, { run: 'working', doing: 'turn', turn: { id: 't', openedBy: 'message' } });
  const lost = add('n lost');
  state(lost, { background: work });
  const unread = add('o unread');
  state(unread);
  write(unread, 'one');
  const lead = add('p lead', 'director');
  const builder = add('q builder', lead);
  state(lead);
  state(builder);
  report(builder, 'done');
  ended(builder, 't', 'finished');
  const last = waiting('z last');
  // Reports that come together are told together, so its wake is due only a little later.
  row.started();
  expect(held(rest, stopping, gone, asks, keeps, builder)).toEqual(Array.from({ length: 6 }));
  expect(held(cut, lost, unread, last)).toEqual([undefined, 5, 10, 15]);
});

test('a manager that is to be woken stands in the same row', async () => {
  const { row, waiting, held, add, state, report, pass } = await rowWorld();
  const first = waiting('a first');
  const lead = add('b lead', 'director');
  const builder = add('c builder', lead);
  state(lead);
  state(builder);
  report(builder, 'one');
  const last = waiting('d last');
  pass(minute);
  row.started();
  expect(held(first, lead, builder, last)).toEqual([undefined, 5, undefined, 10]);
});

test('one that the operator wrote to does not wait, and moves nobody', async () => {
  const { row, waiting, held, item } = await rowWorld();
  const [a, b, c] = [waiting('a'), waiting('b'), waiting('c')];
  item(b, { id: 'mine', from: 'operator', status: 'waiting', message: { text: 'now' } });
  row.started();
  expect(held(a, b, c)).toEqual([undefined, undefined, 5]);
});

test('one that no agent here can run takes no place, nor what still runs after a sleep', async () => {
  const cannot = `${BOX}-a`;
  const here = `${BOX}-b`;
  const { row, waiting, held, add, state } = await rowWorld(undefined, {
    canRun: (session?: string) => session !== cannot,
    isHere: (session?: string) => session === here,
  });
  waiting('a');
  state(add('b'), { run: 'working', doing: 'turn', turn: { id: 't', openedBy: 'message' } });
  const [c, d] = [waiting('c'), waiting('d')];
  row.started();
  expect(held(cannot, here, c, d)).toEqual([undefined, undefined, undefined, 5]);
});

test('one that cannot be read keeps nobody else out of it', async () => {
  const broken = `${BOX}-a`;
  const { row, waiting, held } = await rowWorld(unreadable(broken));
  waiting('a');
  const [b, c] = [waiting('b'), waiting('c')];
  row.started();
  expect(held(broken, b, c)).toEqual([undefined, undefined, 5]);
});

test('a clock that is put back holds nobody up, and who leaves moves nobody', async () => {
  const { row, waiting, held, pass } = await rowWorld();
  const [a, b, c] = [waiting('a'), waiting('b'), waiting('c')];
  row.started();
  row.leave(b);
  expect(held(a, b, c)).toEqual([undefined, undefined, 10]);
  pass(-60 * minute);
  expect(row.isHeld(c)).toBe(false);
});

test('a place that has come is named for a minute, so that somebody looks', async () => {
  const { row, waiting, pass } = await rowWorld();
  const [a, b] = [waiting('a'), waiting('b')];
  row.started();
  expect([row.isUp(a), row.isUp(b), row.isUp('nobody')]).toEqual([true, false, false]);
  pass(5 * second);
  expect(row.isUp(b)).toBe(true);
  pass(minute);
  expect(row.isUp(b)).toBe(false);
});

const out = { run: 'waiting_for_account', why: 'no_account' } as const;

test('once the account is back, those that waited for it stand in a row', async () => {
  const { waiting, held, mayBegin } = await rowWorld();
  const service = waiting('a', { ...out, why: 'service' });
  const [b, c, d] = [waiting('b', out), waiting('c', out), waiting('d')];
  // Whoever finds it first need not be the first of them.
  expect(mayBegin(c)).toBe(false);
  expect(held(service, b, c, d)).toEqual([undefined, undefined, 5, undefined]);
  expect([mayBegin(service), mayBegin(b), mayBegin(d)]).toEqual([true, true, true]);
});

test('one that comes later does not wait, also if it had no account until then', async () => {
  const { waiting, pass, mayBegin } = await rowWorld();
  const [a, b] = [waiting('a', out), waiting('b', out)];
  expect([mayBegin(a), mayBegin(b)]).toEqual([true, false]);
  pass(second);
  expect(mayBegin(waiting('c', out))).toBe(true);
  expect(mayBegin(b)).toBe(false);
});

test('a place after a start counts for the account too, and nobody waits twice', async () => {
  const { row, waiting, pass, mayBegin } = await rowWorld();
  const [a, b] = [waiting('a', out), waiting('b', out)];
  row.started();
  expect([mayBegin(a), mayBegin(b)]).toEqual([true, false]);
  pass(5 * second);
  expect(mayBegin(b)).toBe(true);
});

test('without an account after all the row begins anew once there is one', async () => {
  const { row, waiting, pass, mayBegin } = await rowWorld();
  const [a, b] = [waiting('a', out), waiting('b', out)];
  row.started();
  pass(minute);
  row.refused(a);
  row.refused(b);
  expect([mayBegin(b), mayBegin(a)]).toEqual([false, true]);
  pass(5 * second);
  expect(mayBegin(b)).toBe(true);
});

test('an account that is gone again at once makes a new row when it comes back, also within a minute', async () => {
  const { row, waiting, pass, mayBegin } = await rowWorld();
  const [a, b] = [waiting('a', out), waiting('b', out)];
  expect([mayBegin(a), mayBegin(b)]).toEqual([true, false]);
  pass(5 * second);
  row.refused(a);
  row.refused(b);
  pass(5 * second);
  expect([mayBegin(a), mayBegin(b)]).toEqual([true, false]);
});

test('one that somebody has go on takes no place once the account is back, for a minute', async () => {
  const { row, waiting, pass, mayBegin } = await rowWorld();
  const [a, b, c] = [waiting('a', out), waiting('b', out), waiting('c', out)];
  row.goOn(c);
  // The look that was under way still found nobody.
  row.refused(c);
  expect([mayBegin(c), mayBegin(b), mayBegin(a)]).toEqual([true, false, true]);
  expect(row.isHeld(c)).toBe(false);
  row.leave(c);
  row.goOn(b);
  pass(minute + 1);
  for (const one of [a, b]) row.refused(one);
  expect(mayBegin(b)).toBe(false);
});
