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

test("a root manager's crashed wake marks it down, and its entries go to the phone", () => {
  const h = deliveryHarness();
  h.sessions.setContext('c', { ...h.sessions.context('c'), notified: 'red' });
  h.add({ id: 'e1', text: 'blocked on review' });
  h.add({ id: 'n1', kind: 'context-high', waking: false });
  h.advance(5000);
  crash(h);
  expect(down(h)).toBe(true);
  expect(h.treeChanges.count).toBe(1);
  expect(h.states()).toMatchObject({ e1: 'escalated', n1: 'dropped' });
  expect(h.pushes).toEqual([{ session: 'c', type: 'notify', summary: 'blocked on review' }]);
  // The context-high is dropped and its session re-armed, never pushed (§ 20).
  expect(h.sessions.context('c').notified).toBe('high');
  // No wake respawns it.
  h.add({ id: 'e2' });
  h.advance(10 * 60_000);
  expect(h.sent).toHaveLength(1);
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
  h.advance(5000);
  h.append('m', 'turn.started', { provenance: ['wake'] });
  h.append('m', 'session.state', { state: 'idle', reason: 'agent closed' });
  expect(down(h)).toBe(false);
});

test('a turn from the operator or the parent that ends cleanly clears the mark', () => {
  const h = general();
  crash(h, 'g');
  h.append('g', 'turn.started', { provenance: ['manager:x'] });
  h.append('g', 'turn.ended', {});
  h.append('g', 'turn.started', { provenance: ['operator'] });
  h.append('g', 'turn.ended', { error: true });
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
