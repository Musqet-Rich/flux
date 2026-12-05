import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// A wake turn whose process crashes while a nudge sequence carries on (ADR 0042 § 7, slice gap
// G32): the sequence logs no `ended`, and its next step's clean `turn.ended` must not settle the
// wake as delivered. An exit someone caused (an interrupt, a close) is not a crash.

// A wake carrying `e1` is sent and its turn starts; the process then exits.
const crashed = (caused: boolean): DeliveryHarness => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.append('m', 'turn.started', { provenance: ['wake'] });
  h.delivery.exited('m', caused);
  h.append('m', 'turn.ended', {});
  return h;
};

test('a crash nobody caused fails the wake turn even though it carries on', () => {
  const h = crashed(false);
  expect(h.entries().map((e) => [e.id, e.state, e.failures])).toEqual([['e1', 'queued', 1]]);
});

test('an exit someone caused leaves the turn to end as it ends', () => {
  const h = crashed(true);
  expect(h.states()['e1']).toBe('delivered');
});
