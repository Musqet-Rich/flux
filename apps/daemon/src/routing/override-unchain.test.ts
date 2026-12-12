import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';
import { treeIndex } from '../tree/tree-index.ts';
import { unchain } from '../tree/unchain.ts';

// ADR 0042 § 15 when a manager loses `chain` (`sessions.setChain` off, or an unarchive that would
// make a second root), over the real stores. Tree: fm > g, g2; g > c, c2, o; f flat.

const blocked = { level: 'blocked' as const, summary: 'status: s / needs: a key / next: n' };
const done = { level: 'done' as const, summary: 'status: s / needs: none / next: n' };

const rows = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.state]);

const red = (t: RouterHarness, session: string): void => {
  t.sessions.setContext(session, { ...t.sessions.context(session), notified: 'red' });
};

const notified = (t: RouterHarness, session: string) => t.sessions.context(session).notified;

// As set-chain.ts (`note` true) or rejoin-tree.ts (false) does it.
const unchainOf = (t: RouterHarness, session: string, note: boolean): void => {
  const plan = unchain.plan(treeIndex(t.sessions), session);
  t.router.unchaining(plan, note);
  unchain.apply(t.sessions, plan);
};

// An entry put straight into `g`'s inbox, about `c2`.
const put = (t: RouterHarness, id: string, kind: string, extra: object = {}): void => {
  const entry = { id, manager: 'g', child: 'c2', kind, waking: true, text: id, ...extra };
  t.inbox.add(entry, () => {});
};

test('unchaining drops the entries about the sessions it unassigns, and its own inbox', () => {
  const t = routerHarness();
  t.turn('c', { notifies: [blocked] });
  t.turn('g', { provenance: ['wake'], notifies: [done] });
  red(t, 'c');
  unchainOf(t, 'g', true);
  expect([rows(t, 'g'), rows(t, 'fm'), notified(t, 'c')]).toEqual([
    [['c', 'blocked', 'escalated']],
    [
      ['g', 'done', 'dropped'],
      ['g', 'note', 'queued'],
    ],
    'high',
  ]);
});

test('unchaining a general sends its asks and waking entries to the phone and tells its parent', () => {
  const t = routerHarness();
  t.turn('c', { notifies: [blocked] });
  t.router.contextHigh('c2', 'high', 160_000);
  t.turn('g', { provenance: ['wake'], notifies: [done] });
  t.inbox.add(
    { id: 'a1', manager: 'g', child: 'c2', kind: 'ask', waking: true, text: 'q?' },
    () => {},
  );
  unchainOf(t, 'g', true);
  expect(rows(t, 'g')).toEqual([
    ['c', 'blocked', 'escalated'],
    ['c2', 'context-high', 'dropped'],
    ['c2', 'ask', 'escalated'],
  ]);
  expect(t.pushes.map((p) => [p.session, p.type])).toEqual([
    ['c', 'notify'],
    ['c2', 'ask'],
  ]);
  expect(t.entries('fm').at(-1)?.text).toBe(
    'chain turned off by the operator; 1 undelivered entry about it dropped | (1) done: status: s / needs: none / next: n',
  );
});

test('with the chain gate closed unchaining does nothing', () => {
  const t = routerHarness(false);
  t.inbox.add(
    { id: 'a1', manager: 'g', child: 'c', kind: 'ask', waking: true, text: 'q?' },
    () => {},
  );
  unchainOf(t, 'g', true);
  expect([rows(t, 'g'), t.pushes]).toEqual([[['c', 'ask', 'queued']], []]);
});

// The flag alone: a real unarchive's unchained session has no parent left by then (rejoin-tree.ts).
test('unchaining with no note leaves the live parent nothing', () => {
  const t = routerHarness();
  unchainOf(t, 'g', false);
  expect(rows(t, 'fm')).toEqual([]);
});

// ADR 0060 § 1: never pushed, so the session is re-armed below what it was told.
test('a waking context-high escalated on unchain is not pushed, and is re-armed', () => {
  const t = routerHarness();
  put(t, 'h1', 'context-high');
  red(t, 'c2');
  unchainOf(t, 'g', true);
  expect([t.pushes, notified(t, 'c2')]).toEqual([[], 'high']);
});

test('an entry the phone already has, or a sequence will carry, is escalated but not pushed', () => {
  const t = routerHarness();
  put(t, 'p1', 'note', { operatorPushed: true });
  put(t, 's1', 'note', { child: 'c', stuckExempt: true });
  unchainOf(t, 'g', true);
  expect([rows(t, 'g'), t.pushes]).toEqual([
    [
      ['c2', 'note', 'escalated'],
      ['c', 'note', 'escalated'],
    ],
    [],
  ]);
});
