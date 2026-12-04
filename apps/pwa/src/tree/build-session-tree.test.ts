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

test('the field marshal heads the tree and is Home; flat sessions sit under Unassigned', () => {
  const tree = buildSessionTree(
    [
      s('c2', 5, { parent: 'fm' }),
      s('help', 2),
      s('c3', 6, { parent: 'g1' }),
      s('fm', 1, { chain: true }),
      s('g1', 3, { chain: true, parent: 'fm' }),
      s('c1', 4, { parent: 'g1', state: 'running' }),
      s('old', 0, { parent: 'fm', archived: true }),
    ],
    view(),
  );
  expect(tree.home).toBe('fm');
  expect(tree.heading).toBe(true);
  expect(shape(tree.rows)).toEqual([
    'fm marshal idle',
    '  g1 general idle',
    '    c1 captain running',
    '    c3 captain idle',
    '  c2 captain idle',
  ]);
  expect(shape(tree.unassigned)).toEqual(['help flat idle']);
  expect(summaries(tree.rows)).toEqual([null, '1 running · 1 idle', null, null, null]);
});

test('an orphaned general heads its own branch under Unassigned, its captains beneath', () => {
  const tree = buildSessionTree(
    [
      s('fm', 0, { chain: true, archived: true }),
      s('g', 1, { chain: true, parent: 'fm' }),
      s('flat', 2),
      s('c', 3, { parent: 'g' }),
      // A child whose parent is archived goes to Unassigned as a flat row.
      s('stray', 4, { parent: 'fm' }),
      // A general whose parent the list no longer has is an orphan too.
      s('g2', 5, { chain: true, parent: 'missing' }),
      s('c2', 6, { parent: 'g2' }),
    ],
    view(),
  );
  expect(tree.home).toBeNull();
  expect(tree.rows).toEqual([]);
  expect(tree.heading).toBe(true);
  expect(shape(tree.unassigned)).toEqual([
    'g general idle',
    '  c captain idle',
    'flat flat idle',
    'stray flat idle',
    'g2 general idle',
    '  c2 captain idle',
  ]);
});

test('a new field marshal is Home while the old one’s orphans stay under Unassigned', () => {
  const tree = buildSessionTree(
    [
      s('old', 0, { chain: true, archived: true }),
      s('g', 1, { chain: true, parent: 'old' }),
      s('fm', 2, { chain: true }),
      // A second root, which the box refuses, is not a second Home.
      s('fm2', 3, { chain: true }),
    ],
    view(),
  );
  expect(tree.home).toBe('fm');
  expect(shape(tree.rows)).toEqual(['fm marshal idle']);
  expect(shape(tree.unassigned)).toEqual(['g general idle', 'fm2 general idle']);
});

test('a folded general shows counts of what is beneath it in place of its rows', () => {
  const sessions = [
    s('fm', 0, { chain: true }),
    s('g', 1, { chain: true, parent: 'fm' }),
    s('c1', 2, { parent: 'g', state: 'running' }),
    s('c2', 3, { parent: 'g', attention: 'with_manager' }),
    s('c3', 4, { parent: 'g', state: 'running' }),
    s('after', 5, { parent: 'fm' }),
  ];
  const tree = buildSessionTree(sessions, view(['g']));
  expect(shape(tree.rows)).toEqual(['fm marshal idle', '  g general idle', '  after captain idle']);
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
  // Folding the field marshal or a captain does nothing: only generals fold.
  expect(shape(buildSessionTree(sessions, view(['fm', 'c1'])).rows)).toHaveLength(6);
});

test('a branch holding a "needs you" stays open when folded, and the badge counts every one', () => {
  const tree = buildSessionTree(
    [
      s('fm', 0, { chain: true }),
      s('g', 1, { chain: true, parent: 'fm' }),
      s('c1', 2, { parent: 'g', state: 'waiting_user' }),
      s('c2', 3, { parent: 'g' }),
      s('flat', 4, { attention: 'needs_you' }),
      s('g2', 5, { chain: true, parent: 'fm' }),
      s('c3', 6, { parent: 'g2', attention: 'needs_you', archived: true }),
    ],
    view(['g', 'g2']),
  );
  expect(shape(tree.rows)).toEqual([
    'fm marshal idle',
    '  g general idle',
    '    c1 captain needs_you',
    '    c2 captain idle',
    '  g2 general idle',
  ]);
  expect(tree.rows[1]?.branch).toMatchObject({ folded: false, forced: true });
  expect(tree.rows[4]?.branch).toMatchObject({ folded: true, forced: false, summary: '' });
  expect(tree.needsYou).toBe(2);
});

test('from an attention-capable box, an open ask with no attention is not "needs you"', () => {
  const tree = buildSessionTree(
    [
      s('fm', 0, { chain: true }),
      s('g', 1, { chain: true, parent: 'fm' }),
      s('c', 2, { parent: 'g', state: 'waiting_user' }),
    ],
    view(['g'], {}, true),
  );
  expect(shape(tree.rows)).toEqual(['fm marshal idle', '  g general idle']);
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
    'a general idle',
    '  b general idle',
    'self general idle',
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

test('the unread mark counts the sessions a folded general hides', () => {
  const tree = buildSessionTree(
    [
      s('fm', 0, { chain: true, lastSeq: 9 }),
      s('g', 1, { chain: true, parent: 'fm', lastSeq: 9 }),
      s('c', 2, { parent: 'g', lastSeq: 9 }),
    ],
    view(['g'], { fm: 9, g: 9, c: 3 }),
  );
  expect(shape(tree.rows)).toEqual(['fm marshal idle', '  g general idle']);
  expect(tree.unread).toBe(1);
});

test('sessions from a box without createdAt keep their order by id', () => {
  const tree = buildSessionTree([bare('b'), bare('a')], view());
  expect(shape(tree.unassigned)).toEqual(['a flat idle', 'b flat idle']);
});
