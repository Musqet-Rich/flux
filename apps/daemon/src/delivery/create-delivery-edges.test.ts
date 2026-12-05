import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// Delivery (ADR 0042 § 7) at its edges: what rides along with the operator's write, and when
// not; a wake turn starting after an early interrupt; a refusal racing an operator write; and
// `routing: off` cutting a burst wait short.

const minute = 60_000;

const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

const ride = (h: DeliveryHarness) => h.delivery.rideAlong('m');

test('every queued entry rides along, digest too, and settles with the turn', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.add({ id: 'e2', kind: 'note', waking: false });
  expect(ride(h)?.text.split('\n')[0]).toBe('[flux wake] 2 entries; context unknown');
  expect(h.states()).toEqual({ e1: 'in_flight', e2: 'in_flight' });
  expect(h.log.read('m', 0).events.map((e) => e.type)).toEqual(['wake']);
  h.append('m', 'turn.started', { provenance: ['operator', 'wake'] });
  h.append('m', 'turn.ended', {});
  expect(h.states()).toEqual({ e1: 'delivered', e2: 'delivered' });
});

test('nothing rides along with the gate closed, routing off, or a wake in flight', () => {
  const closed = deliveryHarness(false);
  closed.add({ id: 'e1' });
  expect(ride(closed)).toBeNull();
  const off = deliveryHarness();
  off.add({ id: 'e1' });
  off.routing.on = false;
  expect(ride(off)).toBeNull();
  const busy = deliveryHarness();
  busy.add({ id: 'e1' });
  busy.advance(5000);
  busy.add({ id: 'e2' });
  expect(ride(busy)).toBeNull();
  expect([closed.states(), off.states()]).toEqual([{ e1: 'queued' }, { e1: 'queued' }]);
});

test('an empty inbox rides nothing and logs nothing', () => {
  const h = deliveryHarness();
  expect(ride(h)).toBeNull();
  expect(h.log.read('m', 0).events).toEqual([]);
});

test('a ridden-along wake interrupted by the operator sends its waking entries back', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  ride(h);
  h.append('m', 'turn.started', { provenance: ['operator', 'wake'] });
  h.delivery.interrupted('m');
  h.append('m', 'session.state', { state: 'ended', reason: 'agent killed' });
  expect(h.entries()).toMatchObject([{ id: 'e1', state: 'queued', failures: 0 }]);
});

// G22 (a): the early interrupt excuses only a failure before the wake turn starts.
test('a wake turn that starts after an early interrupt and then fails counts a failure', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.delivery.interrupted('m');
  h.turn({ error: true });
  expect(h.entries()).toMatchObject([{ state: 'queued', failures: 1 }]);
});

// G22 (b): an operator write made while the wake was sent keeps its pacing.
test('a refused wake keeps an operator write made meanwhile as the last delivery', async () => {
  const h = deliveryHarness();
  h.manager.refuse = 'conflict';
  h.add({ id: 'e1' });
  h.advance(5000);
  h.delivery.operatorWrote('m');
  await flush();
  h.manager.refuse = null;
  h.advance(minute);
  expect(h.sent).toEqual([]);
  h.advance(minute);
  expect(h.sent).toHaveLength(1);
});

// G27: a burst wait begun before `routing: off` does not carry over to after it.
test('a burst wait begun before routing went off starts again when it comes back on', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.routing.on = false;
  h.advance(10 * minute);
  h.routing.on = true;
  h.add({ id: 'e2', kind: 'blocked' });
  h.advance(4000);
  expect(h.sent).toEqual([]);
  h.advance(1000);
  expect(h.sent).toHaveLength(1);
});

// A routing switch with no poke between (the manager running throughout) forgets the wait too.
test('a burst wait does not survive routing switched off and on while the manager runs', () => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  h.add({ id: 'e1' });
  h.advance(10 * minute);
  h.routing.on = false;
  h.delivery.switched();
  h.routing.on = true;
  h.delivery.switched();
  h.manager.state = 'idle';
  h.add({ id: 'e2', kind: 'blocked' });
  h.advance(4000);
  expect(h.sent).toEqual([]);
  h.advance(1000);
  expect(h.sent).toHaveLength(1);
});

// G43b: entries a hold kept back (dropped when routing went off) have no timer left; the switch
// back on looks at them, so they go after the burst wait with no other event.
test('routing back on looks at every manager with waking entries queued', () => {
  const h = deliveryHarness();
  h.hold.kind = 'interrupt';
  h.add({ id: 'e1' });
  h.advance(minute);
  h.routing.on = false;
  h.hold.kind = 'none';
  h.delivery.switched();
  h.routing.on = true;
  h.delivery.switched();
  h.advance(4999);
  expect(h.sent).toEqual([]);
  h.advance(1);
  expect(h.states()).toEqual({ e1: 'in_flight' });
});

test('a ride whose write never reached the agent sends its entries back as failed', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  ride(h)?.failed();
  expect(h.entries()).toMatchObject([{ id: 'e1', state: 'queued', failures: 1 }]);
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
});

test('a ride whose turn has started is settled by that turn, not by its failure hook', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  const r = ride(h);
  h.append('m', 'turn.started', { provenance: ['operator', 'wake'] });
  r?.failed();
  expect(h.states()).toEqual({ e1: 'in_flight' });
  h.append('m', 'turn.ended', {});
  expect(h.states()).toEqual({ e1: 'delivered' });
});
