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

const bound = () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(60_000);
  expect(h.delivery.pagesDown('m')).toBe(true);
  return h;
};

// The page's own gates (create-escalation.ts down, manager-down.ts mark): where it would not page,
// the notifier's crash page must, so these say no.
test('routing switched off mid-wake, an archived manager or an operator cut-short does not page as down', () => {
  const off = bound();
  off.routing.on = false;
  expect(off.delivery.pagesDown('m')).toBe(false);
  const archived = bound();
  archived.sessions.setArchived('m', true);
  expect(archived.delivery.pagesDown('m')).toBe(false);
  const cut = bound();
  cut.delivery.interrupted('m');
  expect(cut.delivery.pagesDown('m')).toBe(false);
});
