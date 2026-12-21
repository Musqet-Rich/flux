import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// § 6's digest flush through delivery (ADR 0042, as ADR 0063 § 5.1 amends it): a digest report
// that has waited 60 minutes wakes the manager like a waking entry, with the same 5-second wait.
// Notes never flush on their own.

const minute = 60_000;

const digest = { kind: 'info', waking: false };

const running = (h: DeliveryHarness): void => {
  h.sessions.setState('c', 'running');
};

test('the oldest digest report ages out after 60 minutes', () => {
  const h = deliveryHarness();
  running(h);
  h.add({ id: 'e1', ...digest });
  expect(h.delays).toContain(60 * minute);
  h.advance(60 * minute - 1);
  expect(h.sent).toEqual([]);
  h.advance(1);
  h.advance(5000);
  expect(h.states()).toEqual({ e1: 'in_flight' });
});

test('a note never flushes by itself, and with the gate closed nothing does', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1', kind: 'note', waking: false });
  const closed = deliveryHarness(false);
  closed.add({ id: 'e1', ...digest });
  h.advance(2 * 60 * minute);
  closed.advance(2 * 60 * minute);
  expect([h.sent, closed.sent]).toEqual([[], []]);
});

// G49c: a flush that came due while routing was off goes once routing is back on, as a storm's
// flush does, without waiting for the manager's next event.
test('a digest flush due while routing was off goes when routing is back on', () => {
  const h = deliveryHarness();
  running(h);
  h.routing.on = false;
  h.add({ id: 'e1', ...digest });
  h.advance(61 * minute);
  expect(h.sent).toEqual([]);
  h.routing.on = true;
  h.delivery.switched();
  h.advance(5000);
  expect(h.states()).toEqual({ e1: 'in_flight' });
});
