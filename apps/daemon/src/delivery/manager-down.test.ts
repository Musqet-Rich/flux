import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// § 10's down managers (ADR 0042): a manager whose process exits during a wake turn, nobody
// causing it, is marked `down`; its entries go to the next live ancestor with one `crashed` entry
// naming it, or to the phone as `parent_down` (a `context-high` dropped and re-armed instead). An
// operator's or the parent's send that completes a turn clears the mark.

const crash = (h: DeliveryHarness, session = 'm'): void => {
  h.append(session, 'session.state', { state: 'ended', reason: 'agent exited with 1' });
};

const down = (h: DeliveryHarness, session = 'm'): boolean => h.sessions.get(session).down === true;

// A general `g` under the root `m`, with a captain `k`, and a wake in flight on `g`.
const general = (): DeliveryHarness => {
  const h = deliveryHarness();
  const base = { repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };
  h.sessions.create({ ...base, session: 'g', title: 'G', worktree: '/w/g', parent: 'm' });
  h.db.prepare('UPDATE sessions SET chain = 1, manager = 1 WHERE session = ?').run('g');
  h.sessions.create({ ...base, session: 'k', title: 'K', worktree: '/w/k', parent: 'g' });
  h.add({ id: 'e1', manager: 'g', child: 'k', text: 'blocked on review' });
  h.add({ id: 'n1', manager: 'g', child: 'k', kind: 'context-high', waking: false });
  h.advance(5000);
  return h;
};

const inboxOf = (h: DeliveryHarness, manager: string) =>
  h.inbox.entries(manager, ['queued', 'in_flight']).map((e) => [e.child, e.kind, e.waking]);

// ADR 0063 § 8: a top-level manager pages, once, however many entries it had.
test("a root manager's crashed wake marks it down, its entries go to the phone, and it pages once", () => {
  const h = deliveryHarness();
  h.sessions.setContext('c', { ...h.sessions.context('c'), notified: 'red' });
  h.add({ id: 'e1', text: 'blocked on review' });
  h.add({ id: 'n1', kind: 'context-high', waking: false });
  h.advance(5000);
  crash(h);
  expect(down(h)).toBe(true);
  expect(h.treeChanges.count).toBe(1);
  expect(h.states()).toMatchObject({ e1: 'escalated', n1: 'dropped' });
  expect(h.pushes).toEqual([
    {
      session: 'm',
      type: 'notify',
      summary:
        '"m" is down: its wake turn crashed. Send to it to bring it back. 1 waiting for you: done from "Captain": blocked on review',
    },
  ]);
  // The context-high is dropped and its session re-armed, never pushed (§ 20).
  expect(h.sessions.context('c').notified).toBe('high');
  // No wake respawns it.
  h.add({ id: 'e2' });
  h.advance(10 * 60_000);
  expect(h.sent).toHaveLength(1);
});

test('a root manager with nothing queued still pages once when it goes down', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.inbox.drop('m', 'e1');
  crash(h);
  expect(h.pushes.map((p) => p.summary)).toEqual([
    '"m" is down: its wake turn crashed. Send to it to bring it back.',
  ]);
});

test("a general's crashed wake hands its inbox to the next live ancestor, with a crashed entry", () => {
  const h = general();
  crash(h, 'g');
  expect(down(h, 'g')).toBe(true);
  expect(inboxOf(h, 'g')).toEqual([]);
  expect(inboxOf(h, 'm')).toEqual([
    ['k', 'done', true],
    ['k', 'context-high', false],
    ['g', 'crashed', true],
  ]);
  expect(h.entries().at(-1)?.text).toBe(
    'down: its wake turn crashed, and no wake goes to it until a send to it completes a turn; its 2 undelivered entries move to you',
  );
  expect(h.pushes).toEqual([]);
});

test('a crashed entry the router already left the ancestor makes the hand-over a note', () => {
  const h = general();
  h.add({ id: 'x1', child: 'g', kind: 'crashed' });
  crash(h, 'g');
  expect(inboxOf(h, 'm').map(([child, kind]) => `${String(child)} ${String(kind)}`)).toEqual([
    'k done',
    'k context-high',
    'g crashed',
    'g note',
  ]);
});

test('an operator interrupt or a close does not mark the manager down', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.append('m', 'turn.started', { provenance: ['wake'] });
  h.delivery.interrupted('m');
  crash(h);
  h.add({ id: 'e2' });
  // Past the 2 minutes the interrupt counts for, so a second wake is in flight to be closed.
  h.advance(3 * 60_000);
  expect(h.sent).toHaveLength(2);
  h.append('m', 'turn.started', { provenance: ['wake'] });
  h.append('m', 'session.state', { state: 'idle', reason: 'agent closed' });
  expect(down(h)).toBe(false);
});

test("a crash in an operator's ride-along turn does not mark the manager down", () => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  h.add({ id: 'e1' });
  expect(h.delivery.rideAlong('m')).not.toBeNull();
  h.append('m', 'turn.started', { provenance: ['operator', 'wake'] });
  crash(h);
  expect([down(h), h.states()['e1']]).toEqual([false, 'queued']);
});

test('no manager is marked while routing is off', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.routing.on = false;
  crash(h);
  expect(down(h)).toBe(false);
});

test('a held entry moves to the heir and is released there', () => {
  const h = general();
  h.add({ id: 'h1', manager: 'g', child: 'k', kind: 'context-high', stuckExempt: true });
  crash(h, 'g');
  h.inbox.release('k', true);
  const high = h.inbox.entries('m', ['queued']).filter((e) => e.kind === 'context-high');
  expect(high.map((e) => [e.stuckExempt, e.operatorPushed])).toEqual([[false, true]]);
});

test('with no live ancestor, a routed session with no entry is re-armed, a flat one is not', () => {
  const h = deliveryHarness();
  const base = { repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };
  h.sessions.create({ ...base, session: 'c2', title: 'C2', worktree: '/w/c2', parent: 'm' });
  h.sessions.create({ ...base, session: 'f', title: 'F', worktree: '/w/f' });
  for (const s of ['c2', 'f'])
    h.sessions.setContext(s, { ...h.sessions.context(s), notified: 'red' });
  h.add({ id: 'e1' });
  h.advance(5000);
  crash(h);
  expect(['c2', 'f'].map((s) => h.sessions.context(s).notified)).toEqual(['high', 'red']);
});

test('a turn from the operator or the parent that ends cleanly clears the mark', () => {
  const h = general();
  crash(h, 'g');
  h.append('g', 'turn.started', { provenance: ['manager:x'] });
  h.append('g', 'turn.ended', {});
  h.append('g', 'turn.started', { provenance: ['operator'] });
  h.append('g', 'turn.ended', { error: true });
  h.append('g', 'turn.started', { provenance: ['operator'] });
  h.append('g', 'turn.ended', { stopReason: 'error' });
  expect(down(h, 'g')).toBe(true);
  h.append('g', 'turn.started', { provenance: ['manager:m'] });
  h.append('g', 'turn.ended', {});
  expect(down(h, 'g')).toBe(false);
  expect(h.treeChanges.count).toBe(2);
});

test('with the chain gate closed nothing is marked', () => {
  const h = deliveryHarness(false);
  h.add({ id: 'e1' });
  h.advance(5000);
  crash(h);
  expect(down(h)).toBe(false);
});
