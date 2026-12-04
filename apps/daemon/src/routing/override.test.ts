import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 15's override, end to end over the real stores: archiving a captain, a general and
// the field marshal, a detach and a re-parent, and § 20's drop rule on `contextNotified`. Tree:
// fm > g, g2; g > c, c2, o; f flat.

const blocked = { level: 'blocked' as const, summary: 'status: s / needs: a key / next: n' };
const done = { level: 'done' as const, summary: 'status: s / needs: none / next: n' };

const rows = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.state]);

const parentOf = (t: RouterHarness, session: string) => t.sessions.get(session).parent ?? null;

// The session's context as told at red, the phone told of nothing.
const red = (t: RouterHarness, session: string): void => {
  t.sessions.setContext(session, { ...t.sessions.context(session), notified: 'red' });
};

const notified = (t: RouterHarness, session: string) => t.sessions.context(session).notified;

const archive = (t: RouterHarness, session: string): void => {
  t.sessions.setArchived(session, true);
  t.router.archived(session);
};

// A captain under `fm` itself, for the cap and the field marshal's own captains.
const captain = (t: RouterHarness, session: string): void => {
  t.sessions.create({
    session,
    title: session,
    repo: '/r',
    worktree: `/w/${session}`,
    branch: 'b',
    base: 'HEAD',
    harness: 'claude',
    parent: 'fm',
  });
};

test('archiving a captain drops the entries about it with a note, and re-arms its context', () => {
  const t = routerHarness();
  t.turn('c', { notifies: [blocked] });
  red(t, 'c');
  archive(t, 'c');
  expect(rows(t, 'g')).toEqual([
    ['c', 'blocked', 'dropped'],
    ['c', 'note', 'queued'],
  ]);
  expect(t.entries('g')[1]?.text).toBe(
    'archived by the operator; 1 undelivered entries about it dropped',
  );
  expect(notified(t, 'c')).toBe('high');
});

test('archiving a general moves its inbox and its children to the next live ancestor', () => {
  const t = routerHarness();
  t.turn('c', { notifies: [blocked] });
  t.turn('g', { provenance: ['wake'], notifies: [done] });
  archive(t, 'g');
  expect(rows(t, 'fm')).toEqual([
    ['c', 'blocked', 'queued'],
    ['g', 'done', 'dropped'],
    ['g', 'note', 'queued'],
    ['c', 'note', 'queued'],
    ['c2', 'note', 'queued'],
    ['o', 'note', 'queued'],
  ]);
  expect(rows(t, 'g')).toEqual([]);
  expect(['c', 'c2', 'o'].map((s) => parentOf(t, s))).toEqual(['fm', 'fm', 'fm']);
  expect(t.entries('fm')[3]?.text).toBe('now reports to you (was under g)');
});

test('a child the heir has no room for goes to Unassigned, its entries dropped', () => {
  const t = routerHarness();
  for (const s of ['x1', 'x2', 'x3', 'x4', 'x5']) captain(t, s);
  t.turn('o', { notifies: [blocked] });
  red(t, 'o');
  archive(t, 'g');
  expect(['c', 'c2', 'o'].map((s) => parentOf(t, s))).toEqual(['fm', 'fm', null]);
  expect(rows(t, 'fm').filter(([child]) => child === 'o')).toEqual([['o', 'blocked', 'dropped']]);
  expect(notified(t, 'o')).toBe('high');
});

test('archiving the field marshal escalates its inbox and orphans its generals', () => {
  const t = routerHarness();
  captain(t, 'k');
  t.turn('g', { provenance: ['wake'], notifies: [done] });
  t.router.contextHigh('k', 'red', 310_000);
  red(t, 'k');
  archive(t, 'fm');
  expect(rows(t, 'fm')).toEqual([
    ['g', 'done', 'escalated'],
    ['k', 'context-high', 'dropped'],
  ]);
  expect(t.pushes).toEqual([{ session: 'g', type: 'notify', summary: expect.any(String) }]);
  expect(t.log.read('g', 0).events.at(-1)?.payload).toEqual({
    reason: 'parent_down',
    entryId: 'e1',
    target: 'fm',
  });
  expect([parentOf(t, 'g'), parentOf(t, 'g2'), parentOf(t, 'k'), parentOf(t, 'c')]).toEqual([
    'fm',
    'fm',
    null,
    'g',
  ]);
  expect(notified(t, 'k')).toBe('high');
});

test('a detach drops the entries about it; a re-parent drops only its context-high', () => {
  const t = routerHarness();
  t.turn('c', { notifies: [blocked] });
  t.router.contextHigh('c2', 'red', 310_000);
  t.turn('c2', { notifies: [blocked] });
  red(t, 'c2');
  t.router.detaching('c', null);
  t.router.detaching('c2', 'g2');
  expect(rows(t, 'g')).toEqual([
    ['c', 'blocked', 'dropped'],
    ['c2', 'context-high', 'dropped'],
    ['c2', 'blocked', 'queued'],
    ['c', 'note', 'queued'],
  ]);
  expect(notified(t, 'c2')).toBe('high');
});

test('the phone has already heard: contextNotified never drops below contextPushed', () => {
  const t = routerHarness();
  t.sessions.setContext('c', { ...t.sessions.context('c'), notified: 'red', pushed: 'red' });
  t.router.detaching('c', null);
  expect(notified(t, 'c')).toBe('red');
});

test('with the chain gate closed nothing moves', () => {
  const t = routerHarness(false);
  archive(t, 'g');
  t.router.detaching('c', null);
  expect([parentOf(t, 'c'), rows(t, 'fm')]).toEqual(['g', []]);
});
