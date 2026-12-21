import type { SessionSummary, TokenUsage } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { SessionTokens, StoredWindow } from './create-spend-store.ts';
import { spendRead } from './spend-read.ts';

const now = new Date('2026-12-20T12:00:00.000Z');

const summary = (session: string, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  session,
  title: session,
  repo: '/r',
  branch: session,
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  updatedAt: now.toISOString(),
  ...extra,
});

const used = (input: number): TokenUsage => ({ input, output: 0, cacheRead: 0, cacheWrite: 0 });
const spent = (week: number, today = 0): SessionTokens => ({
  today: used(today),
  week: used(week),
});

const assemble = (sessions: SessionSummary[], tokens: Record<string, SessionTokens> = {}) =>
  spendRead.assemble({ accounts: [], tokens: new Map(Object.entries(tokens)), sessions, now });

const window = (extra: Partial<StoredWindow>): StoredWindow => ({
  name: 'seven_day',
  utilisation: 0.5,
  resetsAt: '2026-12-21T12:00:00.000Z',
  readAt: '2026-12-20T10:00:00.000Z',
  firstUtilisation: 0.4,
  firstAt: '2026-12-20T08:00:00.000Z',
  ...extra,
});

const projected = (w: StoredWindow): number | undefined =>
  spendRead.assemble({
    accounts: [{ key: 'k', windows: [w] }],
    tokens: new Map(),
    sessions: [],
    now,
  }).accounts[0]?.windows[0]?.projected;

test('the projection runs the rate between the first and newest readings on to the reset', () => {
  // 0.1 over two hours, 26 hours left from the newest reading: 0.5 + 1.3.
  expect(projected(window({}))).toBeCloseTo(1.8, 9);
  expect(projected(window({ firstUtilisation: 0.5 }))).toBe(0.5);
});

test('no projection from one reading, a reading from before them, a passed reset or a fall', () => {
  expect(projected(window({ firstAt: '2026-12-20T10:00:00.000Z' }))).toBeUndefined();
  const { firstAt: _, ...old } = window({});
  expect(projected(old)).toBeUndefined();
  expect(projected(window({ resetsAt: '2026-12-20T11:00:00.000Z' }))).toBeUndefined();
  expect(projected(window({ firstUtilisation: 0.6 }))).toBeUndefined();
});

test('a session placed straight under the Director is in its group; an orphan is Unmanaged', () => {
  const spend = assemble(
    [
      summary('dir', { chain: true, tier: 'director' }),
      summary('old', { parent: 'dir', tier: 'builder' }),
      summary('orphan', { parent: 'gone', tier: 'builder' }),
    ],
    { old: spent(3) },
  );
  expect(spend.director?.sessions.map((s) => s.session)).toEqual(['old']);
  expect(spend.unmanaged.map((s) => s.session)).toEqual(['orphan']);
  expect(spend.leads).toEqual([]);
});

test('an archived Lead with no tokens is listed for a Builder that spent, and dropped without one', () => {
  const lead = summary('lead', { chain: true, parent: 'dir', tier: 'lead', archived: true });
  const builder = summary('b', { parent: 'lead', tier: 'builder', archived: true });
  const listed = assemble([lead, builder], { b: spent(4, 1) });
  expect(listed.leads).toEqual([
    {
      head: {
        session: 'lead',
        title: 'lead',
        tier: 'lead',
        archived: true,
        today: used(0),
        week: used(0),
      },
      sessions: [
        {
          session: 'b',
          title: 'b',
          tier: 'builder',
          archived: true,
          today: used(1),
          week: used(4),
        },
      ],
    },
  ]);
  expect(assemble([lead, builder]).leads).toEqual([]);
});

test('ties keep a stable order by session id', () => {
  const spend = assemble([summary('b'), summary('a'), summary('c')], { c: spent(1) });
  expect(spend.unmanaged.map((s) => s.session)).toEqual(['c', 'a', 'b']);
});

test('a live Director takes the row from an archived one, and a deleted session says so', () => {
  const spend = assemble(
    [
      summary('old', { chain: true, tier: 'director', archived: true }),
      summary('dir', { chain: true, tier: 'director' }),
      summary('gone', { archived: true, deleted: true }),
    ],
    { old: spent(9), gone: spent(2) },
  );
  expect(spend.director?.head.session).toBe('dir');
  expect(spend.leads.map((g) => g.head.session)).toEqual(['old']);
  expect(spend.unmanaged).toEqual([
    {
      session: 'gone',
      title: 'gone',
      archived: true,
      deleted: true,
      today: used(0),
      week: used(2),
    },
  ]);
});
