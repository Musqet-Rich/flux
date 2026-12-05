import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';
import { stormBreaker } from './storm-breaker.ts';

// A manager's breaker (ADR 0042 § 11): more than 24 wake turns in a rolling hour pause its
// deliveries until the operator sends to it; its waking entries go to the phone in batches.

const minute = 60_000;

// `n` paced wakes, each a delivered turn 2 minutes after the last, about four children in turn
// so no child reaches its own storm limit (§ 11's per-child rule).
const wakes = (h: DeliveryHarness, n: number, from = 0): void => {
  for (let i = from; i < from + n; i += 1) {
    h.add({ id: `w${String(i)}`, child: `k${String(i % 4)}`, text: `report ${String(i)}` });
    h.advance(2 * minute);
    h.turn();
  }
};

const tripped = (): DeliveryHarness => {
  const h = deliveryHarness();
  wakes(h, 24);
  h.add({ id: 'late', text: 'one more' });
  h.advance(2 * minute);
  return h;
};

const pausedRow = (h: DeliveryHarness): unknown =>
  h.log
    .read('c', 0)
    .events.filter((e) => e.type === 'escalated')
    .map((e) => e.payload);

test('24 wakes in an hour go; the 25th trips the breaker instead, with one storm push', () => {
  const h = tripped();
  expect(h.sent).toHaveLength(24);
  expect(h.states()['late']).toBe('queued');
  expect(h.pushes).toEqual([
    {
      session: 'm',
      type: 'storm',
      summary: '"m" is paused: over 24 wakes in an hour. Send to it to resume.',
    },
  ]);
  expect(h.treeChanges.count).toBe(1);
  h.advance(5 * minute);
  expect(h.sent).toHaveLength(24);
});

test('wakes older than an hour fall out of the count', () => {
  const h = deliveryHarness();
  wakes(h, 20);
  h.advance(30 * minute);
  wakes(h, 10, 20);
  expect(h.sent).toHaveLength(30);
  expect(h.pushes).toEqual([]);
});

test('a tripped manager’s waking entries go to the phone 10 minutes on, then at most hourly', () => {
  const h = tripped();
  h.add({ id: 'd1', child: 'c', kind: 'note', waking: false });
  h.advance(8 * minute);
  expect(h.pushes).toHaveLength(1);
  h.advance(2 * minute);
  expect(h.states()).toMatchObject({ late: 'escalated', d1: 'queued' });
  expect(pausedRow(h)).toEqual([{ reason: 'storm', entryId: 'late', target: 'm' }]);
  expect(h.pushes[1]).toEqual({
    session: 'm',
    type: 'storm',
    summary: '"m" is paused; 1 waiting for you: Captain done',
  });
  h.add({ id: 'ask', kind: 'ask', askId: 'a1' });
  h.advance(59 * minute);
  expect(h.pushes).toHaveLength(2);
  h.advance(minute);
  expect(h.states()['ask']).toBe('escalated');
  expect(h.pushes).toHaveLength(3);
});

test('the operator’s send resets the breaker and its count', () => {
  const h = tripped();
  h.delivery.operatorWrote('m');
  expect(h.treeChanges.count).toBe(2);
  h.append('m', 'session.state', { state: 'idle' });
  h.advance(2 * minute);
  expect(h.sent).toHaveLength(25);
  h.turn();
  wakes(h, 23, 30);
  expect(h.sent).toHaveLength(48);
  expect(h.pushes).toHaveLength(1);
});

test('entries riding along with the operator’s message are marked so, and not counted', () => {
  const h = deliveryHarness();
  wakes(h, 23);
  h.add({ id: 'r1', text: 'ride' });
  expect(h.delivery.rideAlong('m')).not.toBeNull();
  h.turn();
  const rows = h.log.read('m', 0).events.filter((e) => e.type === 'wake');
  expect(rows.at(-1)?.payload).toEqual({ entries: ['r1'], superseded: [], operator: true });
  h.advance(2 * minute);
  wakes(h, 1, 40);
  expect(h.sent).toHaveLength(24);
  expect(h.pushes).toEqual([]);
});

test('a breaker tripped before a restart stays tripped, and its next batch slot is armed', () => {
  const h = deliveryHarness();
  const thirtyAgo = new Date(h.now() - 30 * minute).toISOString();
  h.db.prepare("UPDATE sessions SET breaker = ? WHERE session = 'm'").run(thirtyAgo);
  const delays: number[] = [];
  const breaker = stormBreaker({
    db: h.db,
    now: h.now,
    schedule: (_, ms) => {
      delays.push(ms);
      return { cancel: () => {} };
    },
    tripped: () => {},
    batch: () => {},
  });
  breaker.resume();
  expect(breaker.paused('m')).toBe(true);
  expect(delays).toEqual([40 * minute]);
  h.add({ id: 'next' });
  h.advance(10 * minute);
  expect(h.sent).toEqual([]);
});
