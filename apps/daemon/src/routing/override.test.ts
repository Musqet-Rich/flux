import { expect, test, vi } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';
import { DaemonError } from '../daemon-error.ts';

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

// A captain under `fm` itself, a v1.8.0 shape (ADR 0063 § 1), for the field marshal's own captains.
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
    'archived by the operator; 1 undelivered entry about it dropped | (1) blocked: status: s / needs: a key / next: n',
  );
  expect(notified(t, 'c')).toBe('high');
});

// Under the tiers (ADR 0063 § 1) a Lead's heir is the Director, which takes no Builder: they go to
// Unassigned with their entries dropped, and a re-armed context, as one with no room always did;
// the Director gets a note for each, carrying what was dropped, so no report goes unread.
test('archiving a general moves its inbox to the field marshal and its captains to Unassigned', () => {
  const t = routerHarness();
  t.turn('c', { notifies: [blocked] });
  t.turn('g', { provenance: ['wake'], notifies: [done] });
  red(t, 'o');
  archive(t, 'g');
  expect(rows(t, 'fm')).toEqual([
    ['c', 'blocked', 'dropped'],
    ['g', 'done', 'dropped'],
    ['g', 'note', 'queued'],
    ['c', 'note', 'queued'],
    ['c2', 'note', 'queued'],
    ['o', 'note', 'queued'],
  ]);
  expect(t.entries('fm')[3]?.text).toBe(
    'c goes to Unassigned (was under g); 1 undelivered entry about it dropped | (1) blocked: status: s / needs: a key / next: n',
  );
  expect(t.entries('fm')[4]?.text).toBe('c2 goes to Unassigned (was under g)');
  expect(rows(t, 'g')).toEqual([]);
  expect(['c', 'c2', 'o'].map((s) => parentOf(t, s))).toEqual([null, null, null]);
  expect(t.entries('fm')[2]?.text).toBe(
    'archived by the operator; its inbox moves to you; 1 undelivered entry about it dropped | (1) done: status: s / needs: none / next: n',
  );
  expect(notified(t, 'o')).toBe('high');
  // Their "was under X" hint (§ 15); a parent again clears it.
  expect(['c', 'o'].map((s) => t.sessions.get(s).wasUnder)).toEqual(['g', 'g']);
  t.sessions.setParent('o', 'g2');
  expect(t.sessions.list().find((s) => s.session === 'o')).not.toHaveProperty('wasUnder');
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
  // Its own captain, sent to Unassigned with no ancestor, was under the field marshal.
  expect(t.sessions.get('k').wasUnder).toBe('fm');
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
  expect(t.entries('g')[3]?.text).toBe(
    'detached by the operator; 1 undelivered entry about it dropped | (1) blocked: status: s / needs: a key / next: n',
  );
  expect(notified(t, 'c2')).toBe('high');
});

test('with the chain gate closed nothing moves', () => {
  const t = routerHarness(false);
  archive(t, 'g');
  t.router.detaching('c', null);
  expect([parentOf(t, 'c'), rows(t, 'fm')]).toEqual(['g', []]);
});

test('archiving the field marshal re-arms a captain whose context-high it held, once', () => {
  const t = routerHarness();
  t.setDown('g');
  t.router.contextHigh('c', 'red', 310_000);
  red(t, 'c');
  archive(t, 'fm');
  expect([rows(t, 'fm'), notified(t, 'c'), parentOf(t, 'c')]).toEqual([
    [['c', 'context-high', 'dropped']],
    'high',
    'g',
  ]);
});

test('archiving an orphaned general sends its captains to Unassigned and its inbox to the phone', () => {
  const t = routerHarness();
  archive(t, 'fm');
  t.turn('c', { notifies: [blocked] });
  archive(t, 'g');
  expect([['c', 'c2', 'o'].map((s) => parentOf(t, s)), rows(t, 'g')]).toEqual([
    [null, null, null],
    [['c', 'blocked', 'escalated']],
  ]);
});

test('a fault in the override is logged, not thrown', () => {
  const t = routerHarness();
  vi.spyOn(t.sessions, 'list').mockImplementation(() => {
    throw new DaemonError('internal', 'store gone');
  });
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(() => {
    t.router.archived('c');
  }).not.toThrow();
  expect(logged).toHaveBeenCalledWith(expect.stringMatching(/archive c.*store gone/u));
});

test("the field marshal's own captain holding a context-high is re-armed once, not twice", () => {
  const t = routerHarness();
  captain(t, 'k');
  t.router.contextHigh('k', 'red', 310_000);
  red(t, 'k');
  archive(t, 'fm');
  expect([notified(t, 'k'), parentOf(t, 'k')]).toEqual(['high', null]);
});

// Friction Mac 4: the note names who archived it, the manager that closed it as "you" to itself,
// another by its title (not its id, friction 8(i)), and one no longer known by its id.
test.each([
  ['g', 'archived by you'],
  ['fm', 'archived by Field marshal'],
  ['gone', 'archived by gone'],
])("a captain closed by %s leaves the note '%s'", (by, words) => {
  const t = routerHarness();
  t.sessions.setTitle('fm', 'Field marshal');
  t.sessions.setArchived('c', true);
  t.router.archived('c', by);
  expect(t.entries('g')[0]?.text).toBe(words);
});

test('a general the field marshal closed moves its inbox to it as "archived by you"', () => {
  const t = routerHarness();
  t.sessions.setArchived('g', true);
  t.router.archived('g', 'fm');
  expect(t.entries('fm')[0]?.text).toBe('archived by you; its inbox moves to you');
});
