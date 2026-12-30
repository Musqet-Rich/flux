import type { Report } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';

// When the next wake is due, by what the manager was given (6-director, 3.3). The times themselves are
// in when-due.test.ts.

const second = 1000;
const minute = 60 * second;

interface World extends WakeWorld {
  readonly lead: string;
  readonly builder: string;
  // How long until it is woken, at once being 0.
  readonly left: () => number;
}

const world = async (): Promise<World> => {
  const all = await wakeWorld();
  const lead = all.add('lead', 'director');
  const builder = all.add('builder', lead);
  all.state(lead);
  const left = (): number => {
    const what = all.asks(lead);
    return what.do === 'look' ? what.at - all.now() : 0;
  };
  return { ...all, lead, builder, left };
};

test('several that come together go into one wake, 5 seconds after the first', async () => {
  const { lead, builder, report, pass, left, asks } = await world();
  report(builder, 'one');
  pass(4 * second);
  report(builder, 'two');
  expect(left()).toBe(second);
  pass(second);
  expect(asks(lead)).toMatchObject({ do: 'wake', holds: { reports: ['one', 'two'] } });
});

test('only a wake that was given counts for the pause', async () => {
  const { lead, builder, item, write, report, pass, left } = await world();
  item(lead, { id: 'read', what: 'reports_read', reports: [] });
  item(lead, { id: 'unread', what: 'wake' });
  item(lead, { id: 'unread', what: 'wake', status: 'removed' });
  write(lead, 'by-the-operator');
  report(builder, 'one');
  expect(left()).toBe(5 * second);
  item(lead, { id: 'a-wake', what: 'wake' });
  pass(30 * second);
  expect(left()).toBe(90 * second);
});

test.each<Partial<Report>[]>([
  [{ kind: 'question' }],
  [{ kind: 'blocked' }],
  [{ kind: 'progress', needs: 'operator' }],
])('5 minutes after 10 in an hour, but not for %j', async (urgent) => {
  const { lead, builder, item, report, pass, left } = await world();
  for (const one of Array.from({ length: 10 }).keys()) {
    pass(2 * minute);
    item(lead, { id: `wake-${String(one)}`, what: 'wake' });
  }
  report(builder, 'one', { needs: 'manager' });
  expect(left()).toBe(5 * minute);
  report(builder, 'two', urgent);
  expect(left()).toBe(2 * minute);
});
