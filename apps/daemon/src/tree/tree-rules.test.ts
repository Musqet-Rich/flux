import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { tiers } from './tiers.ts';
import { treeIndex } from './tree-index.ts';
import type { TreeIndex } from './tree-index.ts';
import { treeRules } from './tree-rules.ts';
import type { Placement } from './tree-rules.ts';

// The tree rules (ADR 0042 § 1, tiers by ADR 0063 § 1) on a hand-built tree, including the shapes only a re-parent can
// reach: `fm` is the field marshal, `gen` a general under it, `cap` a captain under `gen`, `old` an
// archived marshal whose general `orph` is orphaned, `loose` a parentless session, and `sick` a down general.

const row = (session: string, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  session,
  title: session,
  repo: '/r',
  branch: session,
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});

const fleet = [
  row('fm', { chain: true }),
  row('gen', { chain: true, parent: 'fm' }),
  row('cap', { parent: 'gen' }),
  row('old', { chain: true, archived: true }),
  row('orph', { chain: true, parent: 'old' }),
  row('loose'),
  row('sick', { chain: true, parent: 'fm', down: true }),
];

const tree = treeIndex({ list: () => fleet });
const captain = { manager: false, chain: false };
const general = { manager: true, chain: true };

// The rules applied to one placement, as a thunk for `expect`.
const place = (t: TreeIndex, placement: Placement) => (): void => {
  treeRules(t, placement);
};

test('a Builder goes under a Lead, never straight under the Director', () => {
  expect(place(tree, { ...captain, parent: 'gen' })).not.toThrow();
  expect(place(tree, { ...captain, session: 'loose', parent: 'gen' })).not.toThrow();
  // An orphaned Lead is still at depth 1, so it takes Builders too.
  expect(place(tree, { ...captain, parent: 'orph' })).not.toThrow();
  expect(place(tree, { ...captain, parent: 'fm' })).toThrow(/opens Leads only/u);
});

test('the parent must be a live chain manager', () => {
  for (const parent of ['old', 'sick', 'cap', 'ghost']) {
    expect(place(tree, { ...captain, parent })).toThrow(/not a live chain manager/u);
  }
});

test('a session cannot go under itself or its own descendant', () => {
  expect(place(tree, { ...general, session: 'gen', parent: 'gen' })).toThrow(/cycle/u);
  expect(place(tree, { ...general, session: 'fm', parent: 'gen' })).toThrow(/cycle/u);
});

test('a Lead goes under the Director only, and nothing goes under a chain manager at depth 2', () => {
  expect(place(tree, { ...general, parent: 'fm' })).not.toThrow();
  expect(place(tree, { ...general, parent: 'gen' })).toThrow(/opens Builders only/u);
  const deep = treeIndex({ list: () => [...fleet, row('g2', { chain: true, parent: 'gen' })] });
  expect(place(deep, { ...captain, parent: 'g2' })).toThrow(/a Builder opens nothing/u);
});

test('a plain manager cannot join the tree at either tier', () => {
  const plain = { manager: true, chain: false };
  expect(place(tree, { ...plain, parent: 'fm' })).toThrow(/opens Leads only/u);
  expect(place(tree, { ...plain, parent: 'gen' })).toThrow(/opens Builders only/u);
});

const director = row('fm', { chain: true });

const kids = (parent: string, extra: Partial<SessionSummary>) =>
  Array.from({ length: 8 }, (_, i) => row(`${parent}${String(i)}`, { parent, ...extra }));

test('the Director takes 8 live Leads; a v1.8.0 Builder under it holds no place', () => {
  const leads = kids('fm', { chain: true });
  const gone = row('l8', { chain: true, parent: 'fm', archived: true });
  const legacy = row('w1', { parent: 'fm' });
  const full = treeIndex({ list: () => [director, ...leads, gone, legacy] });
  expect(place(full, { ...general, parent: 'fm' })).toThrow(
    expect.objectContaining({ code: 'conflict', message: expect.stringMatching(/8 live Leads/u) }),
  );
  expect(place(full, { ...general, session: 'fm0', parent: 'fm' })).not.toThrow();
  const seven = treeIndex({ list: () => [director, ...leads.slice(1), legacy] });
  expect(place(seven, { ...general, parent: 'fm' })).not.toThrow();
});

test('a Lead takes 8 live Builders, not counting the one being moved', () => {
  const builders = kids('gen', {});
  const gone = row('b8', { parent: 'gen', archived: true });
  const full = treeIndex({ list: () => [...fleet.slice(0, 2), ...builders, gone] });
  expect(place(full, { ...captain, parent: 'gen' })).toThrow(
    expect.objectContaining({
      code: 'conflict',
      message: expect.stringMatching(/8 live Builders/u),
    }),
  );
  expect(place(full, { ...captain, session: 'gen0', parent: 'gen' })).not.toThrow();
});

const tierOf = (s: string) => tiers.roleOf(tree.get(s) ?? row(s));

test('each session’s tier follows its flags', () => {
  expect(['fm', 'gen', 'cap', 'loose', 'orph'].map((s) => tierOf(s))).toEqual([
    'director',
    'lead',
    'builder',
    'builder',
    'lead',
  ]);
  expect(tiers.roleOf({ manager: true })).toBeUndefined();
});

// The wire's `tier` is only for a session in the tree, so a v1.8.0 Builder under the Director
// keeps its parent and reads as one, while a flat session, like a plain manager, has none.
test('the summary’s tier is sent only for a session in the tree', () => {
  expect(tiers.field({ parent: 'fm' })).toEqual({ tier: 'builder' });
  expect(tiers.field({ chain: true })).toEqual({ tier: 'director' });
  expect([tiers.field({}), tiers.field({ manager: true, parent: 'gen' })]).toEqual([{}, {}]);
});

test('there is one root, and an orphaned general is not a second one', () => {
  expect(place(tree, general)).toThrow(/already the field marshal/u);
  expect(place(tree, { ...general, session: 'fm' })).not.toThrow();
  const orphans = treeIndex({ list: () => fleet.slice(3) });
  expect(place(orphans, general)).not.toThrow();
  // A parentless non-chain session is simply outside the tree.
  expect(place(tree, captain)).not.toThrow();
});

test('a cycle in the stored data never hangs a walk', () => {
  const looped = treeIndex({
    list: () => [row('a', { chain: true, parent: 'b' }), row('b', { chain: true, parent: 'a' })],
  });
  expect(looped.ancestors('a')).toEqual(['b']);
  expect(looped.isDescendant('a', 'c')).toBe(false);
});
