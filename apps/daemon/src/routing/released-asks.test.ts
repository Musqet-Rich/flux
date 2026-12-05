import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 15 with § 13's phone rule (slice gap G20), over the real stores: a routed session's
// question reaches the phone once, through its manager's escalation, never also from itself; and a
// captain leaving the tree alive has its open asks pushed, since they then behave flat. Tree:
// fm > g, g2; g > c, c2, o; f flat.

const blocked = { level: 'blocked' as const, summary: 'status: s / needs: a key / next: n' };

// The session's own asks and notifies the rule did not mute: a flat one would push as today.
const ownPushes = (t: RouterHarness, session: string) =>
  t.verdicts.filter(
    (v) => v.session === session && ['ask', 'notify'].includes(v.type) && v.verdict.kind !== 'mute',
  );

const ask = (t: RouterHarness, session: string, provenance: string[], send = t.op('go')) => {
  t.turn(session, { provenance, writes: [send], end: 'open' });
  t.append(session, 'ask', { askId: `k-${session}`, question: 'ship?', timeoutAt: 'x' });
};

const shipped = (session: string) => [{ session, type: 'ask', summary: 'ship?' }];

test('routing off: the escalation is the only push of a routed ask', () => {
  const t = routerHarness();
  ask(t, 'c', ['operator']);
  t.settings.setRouting(false);
  t.router.switched(false);
  expect(ownPushes(t, 'c')).toEqual([]);
  expect(t.pushes).toEqual(shipped('c'));
});

test("parent_down: the escalation is the only push of a general's question", () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], notifies: [blocked] });
  t.sessions.setArchived('fm', true);
  t.router.archived('fm');
  expect(ownPushes(t, 'g')).toEqual([]);
  expect(t.pushes).toEqual([{ session: 'g', type: 'notify', summary: blocked.summary }]);
});

test("a detached captain's open ask goes to the phone, unless the phone already has it", () => {
  const t = routerHarness();
  ask(t, 'c', ['operator']);
  t.router.detaching('c', null);
  ask(t, 'c2', ['operator']);
  const entry = { id: 'p', manager: 'g2', child: 'c2', kind: 'ask', waking: true, text: 'held?' };
  t.inbox.add({ ...entry, askId: 'k-c2', operatorPushed: true }, () => {});
  t.router.detaching('c2', null);
  expect(t.pushes).toEqual(shipped('c'));
});

test("a captain sent to Unassigned has its ask pushed once, from another manager's inbox", () => {
  const t = routerHarness();
  ask(t, 'c', ['manager:fm'], t.from('fm', 'go'));
  t.router.unchaining({ unchained: ['g'], unassigned: ['c', 'c2', 'o'] }, true);
  const asks = t.entries('fm').filter((e) => e.kind === 'ask');
  expect(asks.map((e) => [e.child, e.state])).toEqual([['c', 'dropped']]);
  expect(t.pushes).toEqual(shipped('c'));
});

// Delivers `manager`'s queued entries as a wake whose turn ended (§ 7).
const delivered = (t: RouterHarness, manager: string): void => {
  const ids = t.inbox.entries(manager, ['queued']).map((e) => e.id);
  const wake = { type: 'wake' as const, payload: { entries: ids, superseded: [] } };
  const seq = t.inbox.start(manager, ids, () => t.log.append(manager, wake).seq)[0]?.wakeSeq;
  t.inbox.settle(manager, seq ?? 0, 'delivered');
};

test('a delivered ask still unanswered goes to the phone on a detach; an answered one does not', () => {
  const t = routerHarness();
  ask(t, 'c', ['operator']);
  ask(t, 'c2', ['operator']);
  delivered(t, 'g');
  t.append('c2', 'ask.answered', { askId: 'k-c2', answer: 'yes', by: 'device' });
  t.router.detaching('c', null);
  t.router.detaching('c2', null);
  expect(t.pushes).toEqual(shipped('c'));
});

test('an ask escalated by an unchaining is not pushed again from a copy elsewhere', () => {
  const t = routerHarness();
  const sends = [t.from('fm', 'a'), t.from('g', 'b')];
  t.turn('c', { provenance: ['manager:fm', 'manager:g'], writes: sends, end: 'open' });
  t.append('c', 'ask', { askId: 'k-c', question: 'ship?', timeoutAt: 'x' });
  t.router.unchaining({ unchained: ['g'], unassigned: ['c', 'c2', 'o'] }, true);
  expect(t.pushes).toEqual(shipped('c'));
});
