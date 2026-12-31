import { expect, test } from 'vitest';

import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';
import { reportsWaiting } from './reports-waiting.ts';

// Which reports count as new for another Director (6-director, 3.1).

const hour = 60 * 60_000;
const urgent = { kind: 'blocked', needs: 'manager' } as const;

interface World extends WakeWorld {
  readonly first: string;
  readonly second: string;
  readonly lead: string;
  readonly waiting: (manager: string) => string[];
}

// A Director that was given two reports of its Lead, a day ago, and a session that may follow it.
const world = async (): Promise<World> => {
  const one = await wakeWorld();
  const { log, add, direct, report, state, wakes, pass } = one;
  const [first, second] = [add('first'), add('second')];
  direct(first);
  const lead = add('lead', 'director');
  for (const session of [first, second, lead]) state(session);
  report(lead, 'stuck', urgent);
  report(lead, 'done');
  pass(hour);
  expect(wakes(first)).toContain('says stuck');
  pass(24 * hour);
  return {
    ...one,
    first,
    second,
    lead,
    waiting: (manager) => [...reportsWaiting(log, manager).all()].map(({ body }) => body.id),
  };
};

test('what the one before was given is not new to it, and is no wake', async () => {
  const { direct, first, second, waiting, asks } = await world();
  expect(waiting(first)).toEqual([]);
  direct(second);
  expect(waiting(second)).toEqual([]);
  expect(asks(second).do).not.toBe('wake');
});

test('what nobody was given yet is', async () => {
  const { direct, second, lead, report, waiting, wakes, pass } = await world();
  report(lead, 'fresh', urgent);
  direct(second);
  expect(waiting(second)).toEqual(['fresh']);
  pass(hour);
  expect(wakes(second)).toContain('says fresh');
  expect(waiting(second)).toEqual([]);
});

test('a wake that only tells of rest stays one, also with a handover in front of it', async () => {
  const { direct, second, lead, report, item, pass, asks } = await world();
  report(lead, 'idle', { kind: 'progress' });
  direct(second);
  pass(hour);
  expect(asks(second)).toMatchObject({ holds: { reports: ['idle'] } });
  item(second, { id: 'w', what: 'wake', reports: [{ id: 'idle' }, { id: 'done', upTo: true }] });
  pass(hour);
  expect(asks(second)).toEqual({ do: 'nothing' });
});
