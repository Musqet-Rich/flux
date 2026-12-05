import { expect, test } from 'vitest';

import { deliveryHarness } from '../../test/delivery-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 20: a nudge sequence's failure or still-red push gives a routed session's manager a
// waking `context-high` entry: `operatorPushed` when pushed, held not deliverable when folded into
// the exchange's idle push until that push goes or is dropped, both clocks starting then.

const flags = (t: ReturnType<typeof routerHarness>) =>
  t.entries('g').map((e) => [e.waking, e.operatorPushed, e.stuckExempt, e.state]);

test('a failure push makes the entry waking, marked by how the push went', () => {
  const t = routerHarness();
  expect(t.router.contextHigh('c', 'red', 310_000, 'pushed')).toBe(true);
  t.router.contextHigh('c2', 'high', 200_000, 'none');
  expect(flags(t)).toEqual([
    [true, true, false, 'queued'],
    [true, false, false, 'queued'],
  ]);
});

test('a folded push holds the entry until its idle push goes, then marks it pushed', () => {
  const t = routerHarness();
  t.router.contextHigh('c', 'red', 310_000, 'folded');
  t.router.contextHigh('c2', 'red', 310_000, 'folded');
  expect(flags(t)).toEqual([
    [true, false, true, 'queued'],
    [true, false, true, 'queued'],
  ]);
  t.router.contextReleased('c', true);
  t.router.contextReleased('c2', false);
  expect(flags(t)).toEqual([
    [true, true, false, 'queued'],
    [true, false, false, 'queued'],
  ]);
});

test('delivery neither wakes for a held entry nor times it, until it is released', () => {
  const h = deliveryHarness();
  h.add({ id: 'h1', kind: 'context-high', stuckExempt: true });
  h.advance(40 * 60_000);
  expect([h.sent, h.states()]).toEqual([[], { h1: 'queued' }]);
  h.inbox.release('c', true);
  h.append('c', 'session.state', { state: 'idle' });
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
});

test('a released entry escalates after its 10 minutes, and an already pushed one is not pushed', () => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  h.add({ id: 'h1', kind: 'context-high', stuckExempt: true });
  h.advance(30 * 60_000);
  h.inbox.release('c', true);
  h.advance(9 * 60_000);
  expect(h.states()['h1']).toBe('queued');
  h.advance(60_000);
  expect([h.states()['h1'], h.pushes]).toEqual(['escalated', []]);
});
