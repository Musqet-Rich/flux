import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 15 with § 13's phone rule (slice gap G20), over the real stores: a routed session's
// question reaches the phone once, through its manager's escalation, never also from itself; and a
// captain leaving the tree alive has its open asks pushed, since they then behave flat. Tree:
// fm > g, g2; g > c, c2, o; f flat.

const blocked = { level: 'blocked' as const, summary: 'status: s / needs: a key / next: n' };

// The session's own pushes: judged events the rule let qualify.
const ownPushes = (t: RouterHarness, session: string) =>
  t.verdicts.filter((v) => v.session === session && v.verdict.kind === 'push');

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
  const entry = { id: 'p', manager: 'g', child: 'c2', kind: 'ask', waking: true, text: 'held?' };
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
