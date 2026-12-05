import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';
import { restartRig } from '../../test/restart-rig.ts';

// Settled inbox entries don't pile up (ADR 0042 § 7, slice gap G3): a start prunes those settled
// over a day ago, and deleting a session takes its settled entries; open ones always stay, and so
// do the entries of each manager's latest wake, whose `wake_seq` the batch tag and the latest
// delivery read.

const minute = 60_000;
const hour = 60 * minute;

// `e1` and then `e2` delivered by two wake turns, then `e3`, a digest, queued about another child.
const settledAndOpen = (): DeliveryHarness => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.turn();
  h.add({ id: 'e2', text: 'y' });
  h.advance(2 * minute);
  h.turn();
  h.add({ id: 'e3', child: 'k1', waking: false });
  return h;
};

const ids = (h: DeliveryHarness): string[] => h.entries().map((e) => e.id);

const latestWake = (h: DeliveryHarness): unknown =>
  h.db.prepare("SELECT MAX(wake_seq) AS seq FROM inbox WHERE manager = 'm'").get()?.['seq'];

test('a start prunes entries settled over a day ago, but the latest wake’s and open ones', () => {
  const h = settledAndOpen();
  const latest = latestWake(h);
  h.advance(23 * hour);
  const soon = h.restart();
  restartRig.settle(soon, {});
  expect(ids(soon)).toEqual(['e1', 'e2', 'e3']);
  soon.advance(2 * hour);
  const later = soon.restart();
  restartRig.settle(later, {});
  expect(ids(later)).toEqual(['e2', 'e3']);
  expect(latestWake(later)).toBe(latest);
});

test('deleting a session takes its settled entries, but the latest wake’s and open ones', () => {
  const h = settledAndOpen();
  const latest = latestWake(h);
  h.inbox.purge('c');
  expect(ids(h)).toEqual(['e2', 'e3']);
  h.inbox.purge('k1');
  expect(ids(h)).toEqual(['e2', 'e3']);
  expect(latestWake(h)).toBe(latest);
});

test('deleting a manager takes every settled entry in its own inbox, its latest wake’s too', () => {
  const h = settledAndOpen();
  h.inbox.purge('m');
  expect(ids(h)).toEqual(['e3']);
});
