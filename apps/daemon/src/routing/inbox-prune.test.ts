import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';
import { restartRig } from '../../test/restart-rig.ts';

// Settled inbox entries don't pile up (ADR 0042 § 7, slice gap G3): a start prunes those settled
// over a day ago, and deleting a session takes its settled entries; open ones always stay.

const hour = 60 * 60_000;

// `e1` delivered by a wake turn, then `e2`, a digest, queued about another child.
const settledAndOpen = (): DeliveryHarness => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.turn();
  h.add({ id: 'e2', child: 'k1', waking: false });
  return h;
};

test('a start prunes entries settled over a day ago, and keeps open ones', () => {
  const h = settledAndOpen();
  h.advance(23 * hour);
  const soon = h.restart();
  restartRig.settle(soon, {});
  expect(soon.entries().map((e) => e.id)).toEqual(['e1', 'e2']);
  soon.advance(2 * hour);
  const later = soon.restart();
  restartRig.settle(later, {});
  expect(later.entries().map((e) => e.id)).toEqual(['e2']);
});

test('deleting a session takes its settled entries only', () => {
  const h = settledAndOpen();
  h.inbox.purge('c');
  expect(h.entries().map((e) => e.id)).toEqual(['e2']);
  h.inbox.purge('k1');
  expect(h.entries().map((e) => e.id)).toEqual(['e2']);
});
