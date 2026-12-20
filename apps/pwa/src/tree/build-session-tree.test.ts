import { expect, test } from 'vitest';

import { buildSessionTree } from './build-session-tree.ts';
import type { TreeRow, TreeSession, TreeView } from './tree-types.ts';

// A session as a box older than `createdAt` sends it.
const bare = (session: string): TreeSession => ({
  session,
  title: session,
  repo: '/r',
  branch: session,
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  updatedAt: 't',
});

// A session created `at` seconds in: rows follow `createdAt`, never the list's own order.
const s = (session: string, at: number, extra: Partial<TreeSession> = {}): TreeSession => ({
  ...bare(session),
  createdAt: `2026-12-04T00:00:${String(at).padStart(2, '0')}Z`,
  ...extra,
});

const view = (
  folded: string[] = [],
  seen: Record<string, number> = {},
  attentionCapable = false,
): TreeView => ({
  folded: new Set(folded),
  seen: (session) => seen[session],
  attentionCapable,
});

const shape = (rows: readonly TreeRow[]): string[] =>
  rows.map((row) => `${'  '.repeat(row.depth)}${row.session.session} ${row.role} ${row.chip}`);

// Each row's fold line, null for a row that does not fold.
const summaries = (rows: readonly TreeRow[]): (string | null)[] =>
  rows.map((row) => row.branch?.summary ?? null);

test('with no chain manager, the sessions are the flat list in creation order', () => {
  const tree = buildSessionTree(
    [s('b', 2), s('gone', 0, { archived: true }), s('a', 1, { state: 'running' }), s('c', 3)],
    view(),
  );
  expect(tree.home).toBeNull();
  expect(tree.rows).toEqual([]);
  expect(tree.heading).toBe(false);
  expect(shape(tree.unassigned)).toEqual(['a flat running', 'b flat idle', 'c flat idle']);
});

test('the Director heads the tree and is Home; flat sessions sit under Unassigned', () => {
  const tree = buildSessionTree(
    [
      s('c2', 5, { parent: 'dir' }),
      s('help', 2),
      s('c3', 6, { parent: 'g1' }),
      s('dir', 1, { chain: true }),
      s('g1', 3, { chain: true, parent: 'dir' }),
      s('c1', 4, { parent: 'g1', state: 'running' }),
      s('old', 0, { parent: 'dir', archived: true }),
    ],
    view(),
  );
  expect(tree.home).toBe('dir');
  expect(tree.heading).toBe(true);
  expect(shape(tree.rows)).toEqual([
    'dir director idle',
    '  g1 lead idle',
    '    c1 builder running',
    '    c3 builder idle',
    '  c2 builder idle',
  ]);
  expect(shape(tree.unassigned)).toEqual(['help flat idle']);
  expect(summaries(tree.rows)).toEqual([null, '1 running · 1 idle', null, null, null]);
});

test('an orphaned Lead heads its own branch under Unassigned, its Builders beneath', () => {
  const tree = buildSessionTree(
    [
      s('dir', 0, { chain: true, archived: true }),
      s('g', 1, { chain: true, parent: 'dir' }),
      s('flat', 2),
      s('c', 3, { parent: 'g' }),
      // A child whose parent is archived goes to Unassigned as a flat row.
      s('stray', 4, { parent: 'dir' }),
      // A Lead whose parent the list no longer has is an orphan too.
      s('g2', 5, { chain: true, parent: 'missing' }),
      s('c2', 6, { parent: 'g2' }),
    ],
    view(),
  );
  expect(tree.home).toBeNull();
  expect(tree.rows).toEqual([]);
  expect(tree.heading).toBe(true);
  expect(shape(tree.unassigned)).toEqual([
    'g lead idle',
    '  c builder idle',
    'flat flat idle',
    'stray flat idle',
    'g2 lead idle',
    '  c2 builder idle',
  ]);
});

test('a new Director is Home while the old one’s orphans stay under Unassigned', () => {
  const tree = buildSessionTree(
    [
      s('old', 0, { chain: true, archived: true }),
      s('g', 1, { chain: true, parent: 'old' }),
      s('dir', 2, { chain: true }),
      // A second root, which the box refuses, is not a second Home.
      s('dir2', 3, { chain: true }),
    ],
    view(),
  );
  expect(tree.home).toBe('dir');
  expect(shape(tree.rows)).toEqual(['dir director idle']);
  expect(shape(tree.unassigned)).toEqual(['g lead idle', 'dir2 lead idle']);
});

test('a folded Lead shows counts of what is beneath it in place of its rows', () => {
  const sessions = [
    s('dir', 0, { chain: true }),
    s('g', 1, { chain: true, parent: 'dir' }),
    s('c1', 2, { parent: 'g', state: 'running' }),
    s('c2', 3, { parent: 'g', attention: 'with_manager' }),
    s('c3', 4, { parent: 'g', state: 'running' }),
    s('after', 5, { parent: 'dir' }),
  ];
  const tree = buildSessionTree(sessions, view(['g']));
  expect(shape(tree.rows)).toEqual(['dir director idle', '  g lead idle', '  after builder idle']);
  expect(tree.rows[1]?.branch).toEqual({
    folded: true,
    forced: false,
    counts: [
      { chip: 'with_manager', count: 1 },
      { chip: 'running', count: 2 },
    ],
    summary: '1 with manager · 2 running',
  });
  // Every session is in the tree, so there is no Unassigned heading.
  expect(tree.unassigned).toEqual([]);
  expect(tree.heading).toBe(false);
  // Folding the Director or a Builder does nothing: only Leads fold.
  expect(shape(buildSessionTree(sessions, view(['dir', 'c1'])).rows)).toHaveLength(6);
});

test('a branch holding a "needs you" stays open when folded, and the badge counts every one', () => {
  const tree = buildSessionTree(
    [
      s('dir', 0, { chain: true }),
      s('g', 1, { chain: true, parent: 'dir' }),
      s('c1', 2, { parent: 'g', state: 'waiting_user' }),
      s('c2', 3, { parent: 'g' }),
      s('flat', 4, { attention: 'needs_you' }),
      s('g2', 5, { chain: true, parent: 'dir' }),
      s('c3', 6, { parent: 'g2', attention: 'needs_you', archived: true }),
    ],
    view(['g', 'g2']),
  );
  expect(shape(tree.rows)).toEqual([
    'dir director idle',
    '  g lead idle',
    '    c1 builder needs_you',
    '    c2 builder idle',
    '  g2 lead idle',
  ]);
  expect(tree.rows[1]?.branch).toMatchObject({ folded: false, forced: true });
  expect(tree.rows[4]?.branch).toMatchObject({ folded: true, forced: false, summary: '' });
  expect(tree.needsYou).toBe(2);
});

test('from an attention-capable box, an open ask with no attention is not "needs you"', () => {
  const tree = buildSessionTree(
    [
      s('dir', 0, { chain: true }),
      s('g', 1, { chain: true, parent: 'dir' }),
      s('c', 2, { parent: 'g', state: 'waiting_user' }),
    ],
    view(['g'], {}, true),
  );
  expect(shape(tree.rows)).toEqual(['dir director idle', '  g lead idle']);
  expect(tree.rows[1]?.branch).toMatchObject({ folded: true, summary: '1 idle' });
  expect(tree.needsYou).toBe(0);
});

test('bad links still end: a cycle heads its own branch, a link to a non-manager is none', () => {
  const tree = buildSessionTree(
    [
      s('a', 0, { chain: true, parent: 'b' }),
      s('b', 1, { chain: true, parent: 'a' }),
      s('self', 2, { chain: true, parent: 'self' }),
      s('plain', 3),
      s('under-plain', 4, { parent: 'plain' }),
    ],
    view(),
  );
  expect(tree.home).toBeNull();
  expect(shape(tree.unassigned)).toEqual([
    'a lead idle',
    '  b lead idle',
    'self lead idle',
    'plain flat idle',
    'under-plain flat idle',
  ]);
});

test('unread counts what arrived since the session was seen, once something eligible did', () => {
  const tree = buildSessionTree(
    [
      s('new', 0, { lastSeq: 9 }),
      s('plain', 1, { lastSeq: 9 }),
      s('audit-only', 2, { lastSeq: 9, unreadSeq: 5 }),
      s('eligible', 3, { lastSeq: 9, unreadSeq: 7, lastStatus: 'PR open, CI running' }),
      s('read', 4, { lastSeq: 9 }),
    ],
    view([], { plain: 5, 'audit-only': 5, eligible: 5, read: 9 }),
  );
  expect(tree.unassigned.map((row) => [row.session.session, row.unread, row.status])).toEqual([
    ['new', 0, null],
    ['plain', 4, null],
    ['audit-only', 0, null],
    // Seqs 8 and 9 are audit rows: only 6 and 7 count.
    ['eligible', 2, 'PR open, CI running'],
    ['read', 0, null],
  ]);
  expect(tree.unread).toBe(2);
});

test('the unread mark counts the sessions a folded Lead hides', () => {
  const tree = buildSessionTree(
    [
      s('dir', 0, { chain: true, lastSeq: 9 }),
      s('g', 1, { chain: true, parent: 'dir', lastSeq: 9 }),
      s('c', 2, { parent: 'g', lastSeq: 9 }),
    ],
    view(['g'], { dir: 9, g: 9, c: 3 }),
  );
  expect(shape(tree.rows)).toEqual(['dir director idle', '  g lead idle']);
  expect(tree.unread).toBe(1);
});

test('sessions from a box without createdAt keep their order by id', () => {
  const tree = buildSessionTree([bare('b'), bare('a')], view());
  expect(shape(tree.unassigned)).toEqual(['a flat idle', 'b flat idle']);
});
