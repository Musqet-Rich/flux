import { expect, test } from 'vitest';

import { deliveryHarness } from '../../test/delivery-harness.ts';

// ADR 0063 § 8: a crash under a paced wake marks the manager `down`, whose page a top-level
// manager's is (manager-down.ts), so the notifier's own crash page (crash-page.ts) asks delivery
// first. A ride-along never marks it `down`, so its crash is the notifier's to page.

test('a paced wake bound to the manager pages its crash; none bound, none does', () => {
  const h = deliveryHarness();
  expect(h.delivery.pagesDown('m')).toBe(false);
  h.add({ id: 'e1' });
  h.advance(60_000);
  expect(h.sent).toHaveLength(1);
  expect(h.delivery.pagesDown('m')).toBe(true);
  h.turn();
  expect(h.delivery.pagesDown('m')).toBe(false);
});

test('a ride-along does not page its crash', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  expect(h.delivery.rideAlong('m')).not.toBeNull();
  expect(h.delivery.pagesDown('m')).toBe(false);
});

test('with the chain gate shut nothing pages as down', () => {
  const h = deliveryHarness(false);
  h.add({ id: 'e1' });
  h.advance(60_000);
  expect(h.delivery.pagesDown('m')).toBe(false);
});
