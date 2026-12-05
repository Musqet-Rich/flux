import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';
import { createPushFold } from './create-push-fold.ts';

// ADR 0042 § 15's `routing: off`, over the real stores. Tree: fm > g, g2; g > c, c2, o; f flat.

const blocked = { level: 'blocked' as const, summary: 'status: s / needs: a key / next: n' };

const rows = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking, e.state]);

const told = (t: RouterHarness, session: string, pushed: 'ok' | 'red' = 'ok'): void => {
  t.sessions.setContext(session, { ...t.sessions.context(session), notified: 'red', pushed });
};

const toldAll = (t: RouterHarness, sessions: string[]): void => {
  for (const s of sessions) told(t, s);
};

// An entry put straight into `g`'s inbox, about `c` unless named: shapes the router doesn't make
// yet (a waking `context-high`, § 20's flags).
const put = (t: RouterHarness, id: string, kind: string, extra: object = {}): void => {
  const entry = { id, manager: 'g', child: 'c', kind, waking: true, text: id, ...extra };
  t.inbox.add(entry, () => {});
};

const switchTo = (t: RouterHarness, on: boolean): void => {
  t.settings.setRouting(on);
  t.router.switched(on);
};

test('off pushes waking entries now, drops queued digest, and re-arms routed sessions', () => {
  const t = routerHarness();
  t.turn('c', { notifies: [blocked] });
  t.router.contextHigh('c2', 'red', 310_000);
  toldAll(t, ['c', 'c2', 'g', 'f']);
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

test('its pushes fold with § 10’s: the first goes now, the rest a minute later as one', () => {
  const fold = createPushFold();
  const t = routerHarness(true, { fold });
  put(t, 'w1', 'blocked');
  put(t, 'a1', 'ask', { askId: 'a1' });
  switchTo(t, false);
  const first = [...t.pushes];
  fold.stop();
  expect([first, t.pushes.at(-1)]).toEqual([
    [{ session: 'c', type: 'notify', summary: 'w1' }],
    { session: 'c', type: 'ask', summary: 'a1' },
  ]);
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

test('an ask goes as an ask under notifyOnAsk; pushed or held entries are not pushed again', () => {
  const t = routerHarness();
  put(t, 'a1', 'ask', { askId: 'k1' });
  put(t, 'p1', 'note', { child: 'c2', operatorPushed: true });
  put(t, 's1', 'note', { child: 'o', stuckExempt: true });
  switchTo(t, false);
  expect(t.entries('g').map((e) => e.state)).toEqual(['escalated', 'escalated', 'escalated']);
  expect(t.pushes).toEqual([{ session: 'c', type: 'ask', summary: 'a1' }]);
});

test('a waking context-high goes as context-red, and counts as told only once pushed', () => {
  const t = routerHarness();
  put(t, 'h1', 'context-high');
  told(t, 'c');
  switchTo(t, false);
  expect([t.pushes, t.sessions.context('c').notified]).toEqual([
    [{ session: 'c', type: 'context-red', summary: 'h1' }],
    'red',
  ]);
});

test('with every toggle off a waking context-high is not pushed, and is re-armed', () => {
  const t = routerHarness();
  t.settings.set({ notifyOnAsk: false, notifyOnIdle: false, notifyOnDone: false });
  put(t, 'h1', 'context-high');
  told(t, 'c');
  switchTo(t, false);
  expect([t.pushes, t.sessions.context('c').notified]).toEqual([[], 'high']);
});

test('switching forgets a turn seen in part', () => {
  const t = routerHarness();
  t.turn('c', { notifies: [blocked], end: 'open' });
  switchTo(t, false);
  switchTo(t, true);
  t.finish('c');
  expect(rows(t, 'g')).toEqual([]);
});

// A digest carried by a wake in flight when routing goes off.
const inFlight = (t: RouterHarness): number => {
  put(t, 'd1', 'note', { waking: false });
  t.wake('g', ['d1']);
  switchTo(t, false);
  return t.inbox.entries('g', ['dropped'])[0]?.wakeSeq ?? 0;
};

test('off drops an in-flight digest, so a failed wake turn cannot bring it back', () => {
  const t = routerHarness();
  t.inbox.settle('g', inFlight(t), 'failed');
  expect(rows(t, 'g')).toEqual([['c', 'note', false, 'dropped']]);
});

test('archiving a manager while off moves none of its in-flight digests to its heir', () => {
  const t = routerHarness();
  inFlight(t);
  t.sessions.setArchived('g', true);
  t.router.archived('g');
  expect(t.inbox.entries('fm', ['queued']).filter((e) => e.child === 'c')).toEqual([]);
});
