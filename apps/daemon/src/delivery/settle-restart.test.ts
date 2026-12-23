import { expect, test } from 'vitest';

import { deliveryHarness } from '../../test/delivery-harness.ts';
import { restartRig } from '../../test/restart-rig.ts';

// A start's routing work (ADR 0042 § 12) over delivery's real stores: a manager `m` with a
// Builder `c`. The daemon restarts with `h.restart()`, then this runs as a start runs it
// (restart-rig.ts). Its edges are in settle-restart-edges.test.ts.

const minute = 60_000;

const { settle, midWake, heldPush, paused, kinds } = restartRig;

test('after a self-update, the wake in flight goes again with the Builder’s restarted entry', () => {
  const h = midWake();
  const run = settle(h, { selfUpdate: true, interrupted: ['m', 'c'] });
  expect(kinds(h)).toEqual([
    ['e1', 'done', true, 'queued'],
    ['r1', 'restarted', true, 'queued'],
  ]);
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
  expect(h.sent[0]).toContain('[flux wake] 2 entries');
  expect(h.sent[0]).toContain('restarted: the daemon restarted during its turn');
  expect(run.pushes).toEqual([]);
  expect(paused(h)).toBe(false);
});

test('after any other start, entries wait under the pause and one push says why', () => {
  const h = midWake();
  const run = settle(h, { interrupted: ['c'], held: [heldPush] });
  // The done that was in flight stays, waking, beside the digest restart note (§ 7).
  expect(kinds(h)).toEqual([
    ['e1', 'done', true, 'queued'],
    ['r1', 'restarted', false, 'queued'],
  ]);
  expect(paused(h)).toBe(true);
  expect(run.pushes).toEqual([
    {
      session: 'c',
      type: 'restarted',
      summary: `${heldPush.summary} Interrupted: m. 1 waking entry waits until you send to a manager.`,
    },
  ]);
  h.advance(30 * minute);
  expect(h.sent).toEqual([]);
  expect(h.states()['r1']).toBe('queued');
});

test('the operator’s first send to a chain manager lifts the pause and moves the chips', () => {
  const h = midWake();
  settle(h, { interrupted: ['c'] });
  h.delivery.operatorWrote('c');
  expect(paused(h)).toBe(true);
  h.delivery.operatorWrote('m');
  expect(paused(h)).toBe(false);
  expect(h.treeChanges.count).toBe(1);
  h.advance(2 * minute);
  expect(h.sent).toHaveLength(1);
});

test('resume all lifts the pause, and every burst wait starts again from then', () => {
  const h = midWake();
  settle(h, {});
  h.advance(10 * minute);
  h.delivery.resumeAll();
  h.advance(4000);
  expect(h.sent).toEqual([]);
  h.advance(1000);
  expect(h.sent).toHaveLength(1);
});

test('no stuck clock runs under the pause, and each starts again when it lifts', () => {
  const h = midWake();
  settle(h, {});
  h.manager.state = 'running';
  h.advance(30 * minute);
  h.delivery.resumeAll();
  h.advance(29 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(2 * minute);
  expect(h.states()['e1']).toBe('escalated');
});

test('a box with nothing in flight restarts silently', () => {
  const h = deliveryHarness().restart();
  const run = settle(h, {});
  expect(run.pushes).toEqual([]);
  expect(paused(h)).toBe(true);
});

// The `restarted` push is "needs you" (ADR 0060 § 1), so only `notifyOnAsk` lets it through.
test('with notifyOnAsk off the pause is set but nothing is pushed, whatever the other toggles', () => {
  const h = midWake();
  Object.assign(h.flux, { notifyOnAsk: false, notifyOnIdle: true, notifyOnDone: true });
  const run = settle(h, { interrupted: ['c'], held: [heldPush] });
  expect([paused(h), run.pushes]).toEqual([true, []]);
});
