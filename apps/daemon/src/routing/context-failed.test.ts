import { expect, test } from 'vitest';

import { deliveryHarness } from '../../test/delivery-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 20: a nudge sequence's failure gives a routed session's manager a waking
// `context-high` entry; nothing is pushed (ADR 0060 § 1), so none is marked pushed or held, and it
// is never escalated. A held entry (`stuckExempt`, left by an older build) still waits for its
// release, both clocks starting then.

const flags = (t: ReturnType<typeof routerHarness>) =>
  t.entries('g').map((e) => [e.waking, e.operatorPushed, e.stuckExempt, e.state]);

test('a failure makes the entry waking; a plain rise is digest', () => {
  const t = routerHarness();
  expect(t.router.contextHigh('c', 'red', 310_000, true)).toBe(true);
  t.router.contextHigh('c2', 'high', 200_000);
  expect(flags(t)).toEqual([
    [true, false, false, 'queued'],
    [false, false, false, 'queued'],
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

// ADR 0063 § 8: one the phone already has is a need already shown, so it runs no clock at all.
test('a released entry escalates 30 minutes after its release; an already pushed one never', () => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  h.add({ id: 'h1', stuckExempt: true });
  h.add({ id: 'h2', child: 'c2', stuckExempt: true });
  h.advance(30 * 60_000);
  h.inbox.release('c', true);
  h.inbox.release('c2', false);
  h.advance(29 * 60_000);
  expect(h.states()).toMatchObject({ h1: 'queued', h2: 'queued' });
  h.advance(60_000);
  expect(h.states()).toMatchObject({ h1: 'queued', h2: 'escalated' });
});

// ADR 0060 § 1: escalating it would take it from the manager's inbox to nowhere, so it stays.
test('a waking context-high entry is never escalated as stuck: it waits for the manager', () => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  h.add({ id: 'h1', kind: 'context-high' });
  h.advance(60 * 60_000);
  expect([h.states()['h1'], h.pushes, h.log.read('c', 0).events.map((e) => e.type)]).toEqual([
    'queued',
    [],
    ['routed'],
  ]);
  h.manager.state = 'idle';
  h.append('m', 'session.state', { state: 'idle' });
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
});
