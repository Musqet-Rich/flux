import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';
import type { PushMessage } from '../create-notifier.ts';
import { restartPause } from './restart-pause.ts';
import type { RestartFacts } from './settle-restart.ts';
import { settleRestart } from './settle-restart.ts';

// A start's routing work (ADR 0042 § 12) over delivery's real stores: a manager `m` with a
// captain `c`, and a general `g` under `m` where a test adds one. The daemon restarts with
// `h.restart()`, then this runs as create-daemon.ts runs it.

const minute = 60_000;

const heldPush: PushMessage = {
  session: 'c',
  type: 'restarted',
  summary: 'Flux restarted; these held messages were not delivered: your message to Captain.',
};

interface Run {
  pushes: PushMessage[];
}

const settle = (h: DeliveryHarness, facts: Partial<RestartFacts>): Run => {
  const run: Run = { pushes: [] };
  let n = 0;
  const restart = settleRestart({
    ...h,
    settings: { get: () => h.flux, getRouting: () => h.routing.on },
    pause: restartPause(h.db),
    newId: () => {
      n += 1;
      return `r${String(n)}`;
    },
  });
  const all = { selfUpdate: false, interrupted: [], held: [], now: new Date(h.now()), ...facts };
  restart(all, (message) => {
    run.pushes.push(message);
    return Promise.resolve();
  });
  return run;
};

const kinds = (h: DeliveryHarness) => h.entries().map((e) => [e.id, e.kind, e.waking, e.state]);

// A wake carrying `e1` is in flight, and an ask waits queued, when the daemon stops.
const midWake = (): DeliveryHarness => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.add({ id: 'a1', kind: 'ask', askId: 'k1', waking: true });
  return h.restart();
};

const paused = (h: DeliveryHarness): boolean => restartPause(h.db).paused();

test('after a self-update, the wake in flight goes again with the captain’s restarted entry', () => {
  const h = midWake();
  const run = settle(h, { selfUpdate: true, interrupted: ['m', 'c'] });
  expect(kinds(h)).toEqual([
    ['e1', 'done', true, 'superseded'],
    ['a1', 'ask', true, 'dropped'],
    ['r1', 'restarted', true, 'queued'],
  ]);
  expect(h.entries()[2]?.history).toContain('done');
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
  expect(h.sent[0]).toContain('restarted: the daemon restarted during its turn');
  expect(run.pushes).toEqual([]);
  expect(paused(h)).toBe(false);
});

test('after any other start, entries wait under the pause and one push says why', () => {
  const h = midWake();
  const run = settle(h, { interrupted: ['c'], held: [heldPush] });
  // Digest, but it superseded the waking done that was in flight, so it wakes (§ 7).
  expect(kinds(h).at(-1)).toEqual(['r1', 'restarted', true, 'queued']);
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
  h.advance(9 * minute);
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

test('with routing off, nobody is told of an interrupted turn', () => {
  const h = midWake();
  h.routing.on = false;
  settle(h, { interrupted: ['c'] });
  expect(h.entries().filter((e) => e.kind === 'restarted')).toEqual([]);
});

test('with every notify toggle off, nothing is pushed', () => {
  const h = midWake();
  h.flux.notifyOnAsk = false;
  h.flux.notifyOnIdle = false;
  h.flux.notifyOnDone = false;
  expect(settle(h, { interrupted: ['c'] }).pushes).toEqual([]);
});

test('an interrupted general leaves its manager only a digest note', () => {
  const h = deliveryHarness();
  h.sessions.create({
    session: 'g',
    title: 'General',
    repo: '/r',
    worktree: '/w/g',
    branch: 'b',
    base: 'HEAD',
    harness: 'claude',
    parent: 'm',
    manager: true,
    chain: true,
  });
  settle(h, { selfUpdate: true, interrupted: ['g'] });
  expect(h.entries().map((e) => [e.child, e.kind, e.waking, e.text])).toEqual([
    ['g', 'note', false, 'restarted; resuming its own captains'],
  ]);
});

test('with the chain gate closed, only the held-write push goes', () => {
  const h = deliveryHarness(false);
  h.add({ id: 'e1' });
  const run = settle(h, { interrupted: ['c'], held: [heldPush] });
  expect(run.pushes).toEqual([heldPush]);
  expect(kinds(h)).toEqual([['e1', 'done', true, 'queued']]);
  expect(paused(h)).toBe(false);
});
