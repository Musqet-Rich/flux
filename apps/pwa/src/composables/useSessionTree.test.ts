import { expect, test } from 'vitest';
import { reactive } from 'vue';

import type { TreeSession } from '../tree/tree-types.ts';
import { useSessionTree } from './useSessionTree.ts';

const s = (session: string, at: number, extra: Partial<TreeSession> = {}): TreeSession => ({
  session,
  title: session,
  repo: '/r',
  branch: session,
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  createdAt: `2026-12-04T00:00:0${at}Z`,
  updatedAt: 't',
  ...extra,
});

test('rebuilds as the list, the folds and the seen seqs change', () => {
  const state = reactive({
    sessions: [s('dir', 0, { chain: true }), s('g', 1, { chain: true, parent: 'dir' })],
    folded: new Set<string>(),
    seen: new Map<string, number>(),
  });
  const tree = useSessionTree(
    () => state.sessions,
    () => ({ folded: state.folded, seen: (session) => state.seen.get(session) }),
  );
  expect(tree.value.home).toBe('dir');
  expect(tree.value.rows.map((row) => row.session.session)).toEqual(['dir', 'g']);

  state.sessions.push(s('c', 2, { parent: 'g', lastSeq: 4 }));
  expect(tree.value.rows.map((row) => row.session.session)).toEqual(['dir', 'g', 'c']);

  state.seen.set('c', 1);
  expect(tree.value.rows[2]?.unread).toBe(3);

  state.folded.add('g');
  expect(tree.value.rows.map((row) => row.session.session)).toEqual(['dir', 'g']);
  expect(tree.value.rows[1]?.branch?.summary).toBe('1 idle');

  state.sessions[0] = s('dir', 0, { chain: true, archived: true });
  expect(tree.value.home).toBeNull();
  expect(tree.value.unassigned.map((row) => row.session.session)).toEqual(['g']);
});
