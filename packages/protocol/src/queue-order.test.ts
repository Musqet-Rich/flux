import { expect, test } from 'vitest';

import { queueOrder } from './queue-order.ts';
import type { QueueItem } from './session-bodies.ts';

type Sent = Pick<QueueItem, 'from' | 'what' | 'mode'>;

const lead = 'session:boxB-boxB_boxB-boxB_02-s7';
const director = 'session:boxB-boxB_boxB-boxB_02-s8';
const items = {
  carryOn: { from: 'flux', what: 'carry_on', mode: 'steer' },
  // From before items said what they are.
  old: { from: 'flux', mode: 'steer' },
  worktree: { from: 'flux', what: 'worktree', mode: 'steer' },
  wake: { from: 'flux', what: 'wake', mode: 'queue' },
  pullRequest: { from: 'flux', what: 'pull_request', mode: 'queue' },
  // From a later 3.x.
  weather: { from: 'flux', what: 'weather', mode: 'queue' },
  one: { from: 'operator', mode: 'queue' },
  two: { from: 'operator', mode: 'queue' },
  steer: { from: 'operator', mode: 'steer' },
  steerToo: { from: 'operator', mode: 'steer' },
  order: { from: lead, mode: 'queue' },
  orderToo: { from: lead, mode: 'queue' },
  leadsSteer: { from: lead, mode: 'steer' },
  above: { from: director, mode: 'queue' },
  aboveToo: { from: director, mode: 'queue' },
  abovesSteer: { from: director, mode: 'steer' },
} satisfies Record<string, Sent>;
type Name = keyof typeof items;

test.each<[string, Name[], Name[]]>([
  ['nothing', [], []],
  [
    'carry on, the operator, orders, wakes',
    ['wake', 'order', 'one', 'carryOn'],
    ['carryOn', 'one', 'order', 'wake'],
  ],
  [
    'all that is of its work, as it came',
    ['one', 'worktree', 'carryOn', 'old'],
    ['worktree', 'carryOn', 'old', 'one'],
  ],
  [
    'the steers of one sender before the rest of it',
    ['one', 'steer', 'two', 'steerToo'],
    ['steer', 'steerToo', 'one', 'two'],
  ],
  ['no steer of a manager before the operator', ['leadsSteer', 'one'], ['one', 'leadsSteer']],
  [
    'nor before an order of another one',
    ['above', 'order', 'leadsSteer', 'orderToo'],
    ['above', 'leadsSteer', 'order', 'orderToo'],
  ],
  [
    'each in the places of its own sender',
    ['order', 'above', 'leadsSteer', 'aboveToo', 'abovesSteer'],
    ['leadsSteer', 'abovesSteer', 'order', 'above', 'aboveToo'],
  ],
  [
    'news and what is not known with the orders, by time',
    ['wake', 'pullRequest', 'order', 'weather', 'leadsSteer', 'one'],
    ['one', 'pullRequest', 'leadsSteer', 'weather', 'order', 'wake'],
  ],
])('what goes first: %s', (_, came, runs) => {
  const order = queueOrder(came, (name) => items[name]);
  expect(order).toEqual(runs);
});
