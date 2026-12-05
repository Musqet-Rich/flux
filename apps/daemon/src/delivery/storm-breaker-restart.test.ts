import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';
import { restartRig } from '../../test/restart-rig.ts';

// A manager's breaker across a daemon restart (ADR 0042 §§ 11–12), through a fresh delivery over
// the same database: the rolling count is rebuilt from the paced `wake` rows since it last
// started over, and a batch slot missed while the daemon was down, or held by the deliveries
// pause, goes at once.

const minute = 60_000;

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

// The daemon was down for `ms`, then a self-update's start: the old delivery stops, a new one
// starts that much later, and the start's settling runs, setting no pause.
const downFor = (h: DeliveryHarness, ms: number): DeliveryHarness => {
  h.delivery.stop();
  const r = deliveryHarness(true, { db: h.db, t: h.now() + ms });
  restartRig.settle(r, { selfUpdate: true });
  return r;
};

const types = (h: DeliveryHarness): string[] => h.pushes.map((p) => p.type);

test('the count is rebuilt from the paced wakes before the restart, rides left out', () => {
  const h = deliveryHarness();
  wakes(h, 20);
  h.add({ id: 'r1', text: 'ride' });
  expect(h.delivery.rideAlong('m')).not.toBeNull();
  h.turn();
  h.advance(2 * minute);
  const r = h.restart();
  wakes(r, 4, 20);
  expect(r.sent).toHaveLength(4);
  r.add({ id: 'late', text: 'one more' });
  r.advance(2 * minute);
  expect(r.sent).toHaveLength(4);
  expect(types(r)).toEqual(['storm']);
});

test('only wakes since the operator last reset the breaker count after a restart', () => {
  const h = tripped();
  h.delivery.operatorWrote('m');
  h.append('m', 'session.state', { state: 'idle' });
  const r = h.restart();
  wakes(r, 24, 30);
  expect(r.sent).toHaveLength(24);
  expect(r.pushes).toEqual([]);
});

test('a tripped breaker stays tripped, and a batch slot missed while down goes at once', () => {
  const h = tripped();
  const r = downFor(h, 30 * minute);
  r.add({ id: 'next', child: 'k9' });
  r.advance(0);
  expect(r.sent).toEqual([]);
  expect(r.states()).toMatchObject({ late: 'escalated', next: 'escalated' });
  expect(types(r)).toEqual(['storm']);
  r.advance(39 * minute);
  expect(r.pushes).toHaveLength(1);
});

test('a slot not yet due after a restart keeps its time', () => {
  const h = tripped();
  const r = downFor(h, 4 * minute);
  r.advance(5 * minute);
  expect(r.pushes).toEqual([]);
  r.advance(minute);
  expect(types(r)).toEqual(['storm']);
});

test('no slot fires before settling, and after a normal start one waits for the pause to lift', () => {
  const h = tripped();
  h.delivery.stop();
  const r = deliveryHarness(true, { db: h.db, t: h.now() + 30 * minute });
  r.advance(0);
  expect(r.pushes).toEqual([]);
  restartRig.settle(r, {});
  expect(restartRig.paused(r)).toBe(true);
  r.advance(30 * minute);
  expect(r.pushes).toEqual([]);
  expect(r.states()['late']).toBe('queued');
  r.delivery.resumeAll();
  r.advance(0);
  expect(r.states()['late']).toBe('escalated');
  expect(types(r)).toEqual(['storm']);
  expect(r.sent).toEqual([]);
});
