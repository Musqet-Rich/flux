import { expect, test } from 'vitest';

import { wakeWorld } from '../../test/wake-world.ts';
import type { Draft, LogStore } from '../log/log-store.ts';
import { random } from '../log/test/random.ts';
import { type TurnBack, turnsBack } from './turns-back.ts';
import { turnsBefore } from './turns-before.ts';

// The same, with all of the log read at once.
const plainly = (log: LogStore, session: string): TurnBack[] => {
  const codes = new Map(
    [...log.newest('report', session)]
      .toReversed()
      .map(({ body }) => [body.turn, body.code ?? null] as const),
  );
  return log
    .turns(session)
    .toReversed()
    .map(({ body }) => ({ turn: body, code: codes.get(body.turn) }));
};

const end = (session: string, turn: string, term: number): Draft => ({
  kind: 'turn.ended',
  session,
  term,
  body: { turn, how: 'finished', reason: null, read: [] },
});

test.each([1, 2, 3, 4])('they are what the whole log says, seed %i', async (seed) => {
  const { log, add } = await wakeWorld();
  const [session, dice] = [add('one'), random(seed)];
  let term = 1;
  for (let at = 0; at < 40; at += 1) {
    const turn = `turn-${String(at)}`;
    // Taken by this box again, so that nothing from before tells when a turn began.
    term += dice.pick([0, 0, 0, 1]);
    const code = dice.pick([null, 'failed', 'no_report']);
    const body = { id: turn, turn, code, kind: 'done', needs: 'none', status: 'x' } as const;
    const report = { kind: 'report', session, term, body } as const;
    const reports = dice.pick([[], [report], [report, { ...report, body: { ...body, id: 'b' } }]]);
    const over = [end(session, turn, term)];
    for (const drafts of dice.pick([
      [reports, over],
      [over, reports],
    ]))
      log.append(drafts);
  }
  expect([...turnsBack(log, session)]).toEqual(plainly(log, session));
});

test('the first turn after a start of fluxd is read without all before it, if it has a report', async () => {
  const { log, add, report } = await wakeWorld();
  const session = add('one');
  for (let at = 0; at < 20; at += 1) {
    const turn = `turn-${String(at)}`;
    report(session, turn, { turn });
    log.append([end(session, turn, 1)]);
  }
  let asked = 0;
  const turns: LogStore['turns'] = (one, most = 0) => {
    asked += most;
    const all = log.turns(one, most);
    // Each start has a log of its own.
    return [
      ...all.slice(0, -1),
      ...all.slice(-1).map((last) => Object.assign(last, { log: 'new' })),
    ];
  };
  const [first] = turnsBack({ turns, newest: log.newest }, session);
  expect(first).toMatchObject({ turn: { turn: 'turn-19' }, code: null });
  expect(asked).toBe(2);
});

test('of a hundred turns only the last few are read', async () => {
  const world = await wakeWorld();
  const { log, add, report } = world;
  const session = add('one');
  for (let at = 0; at < 100; at += 1) {
    const turn = `turn-${String(at)}`;
    report(session, turn, { turn });
    log.append([end(session, turn, 1)]);
  }
  world.ended(session, 'last', 'failed', 'other');
  let read = 0;
  const counted: LogStore = {
    ...log,
    values: (kind) => {
      throw new RangeError(`all of ${kind}`);
    },
    turns: (one, most) => {
      const all = log.turns(one, most);
      read += all.length;
      return all;
    },
    *newest(...asked) {
      for (const one of log.newest(...asked)) {
        read += 1;
        yield one;
      }
    },
  };
  expect(turnsBefore.keepsFailing(counted, session)).toBe(false);
  expect(turnsBefore.untold(counted, session)).toBe('some');
  expect(turnsBefore.wasOut(counted, session)).toBe(false);
  expect(read).toBeLessThan(40);
});
