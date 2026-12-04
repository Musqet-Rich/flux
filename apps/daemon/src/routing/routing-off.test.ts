import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 15's `routing: off`, over the real stores. Tree: fm > g, g2; g > c, c2, o; f flat.

const blocked = { level: 'blocked' as const, summary: 'status: s / needs: a key / next: n' };

const rows = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking, e.state]);

const told = (t: RouterHarness, session: string, pushed: 'ok' | 'red' = 'ok'): void => {
  t.sessions.setContext(session, { ...t.sessions.context(session), notified: 'red', pushed });
};

const switchTo = (t: RouterHarness, on: boolean): void => {
  t.settings.setRouting(on);
  t.router.switched(on);
};

test('off pushes waking entries now, drops queued digest, and re-arms routed sessions', () => {
  const t = routerHarness();
  t.turn('c', { notifies: [blocked] });
  t.router.contextHigh('c2', 'red', 310_000);
  for (const s of ['c', 'c2', 'g', 'f']) told(t, s);
  switchTo(t, false);
  expect(rows(t, 'g')).toEqual([
    ['c', 'blocked', true, 'escalated'],
    ['c2', 'context-high', false, 'dropped'],
  ]);
  expect(t.pushes).toEqual([{ session: 'c', type: 'notify', summary: expect.any(String) }]);
  expect(t.routed('c').length).toBe(1);
  expect(t.log.read('c', 0).events.at(-1)?.payload).toMatchObject({ reason: 'routing_off' });
  const levels = ['c', 'c2', 'g', 'f'].map((s) => t.sessions.context(s).notified);
  expect(levels).toEqual(['high', 'high', 'red', 'red']);
});

test('while off nothing is routed; back on, only new events are', () => {
  const t = routerHarness();
  switchTo(t, false);
  t.turn('c', { notifies: [blocked] });
  expect([rows(t, 'g'), t.router.contextHigh('c', 'red', 310_000)]).toEqual([[], false]);
  switchTo(t, true);
  t.turn('c2', { notifies: [blocked] });
  expect(rows(t, 'g')).toEqual([['c2', 'blocked', true, 'queued']]);
});

test('a phone push honours the notify toggles', () => {
  const t = routerHarness();
  t.settings.set({ notifyOnDone: false });
  t.turn('c', { notifies: [blocked] });
  switchTo(t, false);
  expect([rows(t, 'g'), t.pushes]).toEqual([[['c', 'blocked', true, 'escalated']], []]);
});
