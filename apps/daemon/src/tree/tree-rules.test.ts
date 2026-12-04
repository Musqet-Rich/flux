import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { treeIndex } from './tree-index.ts';
import type { TreeIndex } from './tree-index.ts';
import { treeRules } from './tree-rules.ts';
import type { Placement } from './tree-rules.ts';

// The tree rules (ADR 0042 § 1) on a hand-built tree, including the shapes only a re-parent can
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

test('a captain may go under the field marshal or a general', () => {
  expect(place(tree, { ...captain, parent: 'fm' })).not.toThrow();
  expect(place(tree, { ...captain, parent: 'gen' })).not.toThrow();
  expect(place(tree, { ...captain, session: 'loose', parent: 'gen' })).not.toThrow();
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

test('managers sit only at depth 0 or 1, everything else at depth 2 or less', () => {
  expect(place(tree, { ...general, parent: 'fm' })).not.toThrow();
  expect(place(tree, { ...general, parent: 'gen' })).toThrow(/depth 1 at most/u);
  const deep = treeIndex({ list: () => [...fleet, row('g2', { chain: true, parent: 'gen' })] });
  expect(place(deep, { ...captain, parent: 'g2' })).toThrow(/depth 2 at most/u);
});

test('a plain manager cannot join the tree', () => {
  expect(place(tree, { manager: true, chain: false, parent: 'fm' })).toThrow(/plain manager/u);
});

test('a parent takes at most 8 live children, not counting the one being moved', () => {
  const kids = Array.from({ length: 8 }, (_, i) => row(`k${String(i)}`, { parent: 'fm' }));
  const gone = row('k8', { parent: 'fm', archived: true });
  const full = treeIndex({ list: () => [...fleet.slice(0, 1), ...kids, gone] });
  expect(place(full, { ...captain, parent: 'fm' })).toThrow(
    expect.objectContaining({ code: 'conflict' }),
  );
  expect(place(full, { ...captain, session: 'k0', parent: 'fm' })).not.toThrow();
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
