import { expect, test } from 'vitest';

import { createEventLog } from './create-event-log.ts';
import { DaemonError } from './daemon-error.ts';
import { eventsReadSql } from './events-read-sql.ts';
import { openDatabase } from './open-database.ts';

const fixedNow = (): Date => new Date('2026-08-29T10:00:00.000Z');

const setup = () => createEventLog({ db: openDatabase(':memory:'), now: fixedNow });

test('appends with a gapless per-session seq and a box timestamp', () => {
  const log = setup();
  const a = log.append('s1', { type: 'msg.user', payload: { text: 'hi' } });
  const b = log.append('s1', { type: 'msg.assistant', payload: { text: 'hello' } });
  const other = log.append('s2', { type: 'msg.user', payload: { text: 'x' } });
  expect(a).toEqual({
    seq: 1,
    ts: '2026-08-29T10:00:00.000Z',
    session: 's1',
    type: 'msg.user',
    payload: { text: 'hi' },
  });
  expect(b.seq).toBe(2);
  expect(other.seq).toBe(1);
  expect(log.lastSeq('s1')).toBe(2);
  expect(log.lastSeq('nope')).toBe(0);
});

test('reads pages after a seq and reports completeness', () => {
  const log = setup();
  for (let i = 0; i < 5; i++) log.append('s', { type: 'msg.user', payload: { text: `${i}` } });
  const first = log.read('s', 0, 2);
  expect(first.events.map((e) => e.seq)).toEqual([1, 2]);
  expect(first.complete).toBe(false);
  const rest = log.read('s', 2, 10);
  expect(rest.events.map((e) => e.seq)).toEqual([3, 4, 5]);
  expect(rest.complete).toBe(true);
  expect(log.read('s', 5)).toEqual({ events: [], complete: true });
});

test('round-trips every payload shape through JSON', () => {
  const log = setup();
  const payload = {
    toolId: 't1',
    name: 'Bash',
    input: { command: 'ls', nested: [1, { a: null }] },
    summary: 'Bash: ls',
  };
  log.append('s', { type: 'tool.start', payload });
  expect(log.read('s', 0).events[0]?.payload).toEqual(payload);
});

test('refuses an invalid payload without consuming a seq', () => {
  const log = setup();
  const bad: unknown = { text: 42 };
  expect(() => log.append('s', { type: 'msg.user', payload: bad as { text: string } })).toThrow(
    DaemonError,
  );
  expect(log.lastSeq('s')).toBe(0);
  expect(log.append('s', { type: 'msg.user', payload: { text: 'ok' } }).seq).toBe(1);
});

test('uses the wall clock by default', () => {
  const log = createEventLog({ db: openDatabase(':memory:') });
  const event = log.append('s', { type: 'msg.user', payload: { text: 'x' } });
  expect(Number.isNaN(Date.parse(event.ts))).toBe(false);
});

// A subagent's events carry the Agent call they belong to (protocol.md § 5); the column is
// null for everything else and the field stays absent when read back.
test('keeps the parent of a subagent event and none for a top-level one', () => {
  const log = setup();
  const child = log.append('s', {
    type: 'msg.assistant',
    payload: { text: 'a' },
    parent: 'toolu_1',
  });
  const top = log.append('s', { type: 'msg.assistant', payload: { text: 'b' } });
  expect(child.parent).toBe('toolu_1');
  expect(top).not.toHaveProperty('parent');
  const [readChild, readTop] = log.read('s', 0).events;
  expect(readChild?.parent).toBe('toolu_1');
  expect(readTop).not.toHaveProperty('parent');
});

test('lastOfType finds the newest event of a type in one session, or none', () => {
  const log = setup();
  expect(log.lastOfType('s1', 'agent.spec')).toBeNull();
  log.append('s1', { type: 'agent.spec', payload: { model: 'a' } });
  log.append('s1', { type: 'msg.user', payload: { text: 'hi' } });
  log.append('s1', { type: 'agent.spec', payload: { model: 'b', effort: 'high' } });
  log.append('s2', { type: 'agent.spec', payload: { model: 'c' } });
  expect(log.lastOfType('s1', 'agent.spec')).toMatchObject({
    seq: 3,
    type: 'agent.spec',
    payload: { model: 'b', effort: 'high' },
  });
  expect(log.lastOfType('s1', 'msg.assistant')).toBeNull();
  expect(log.lastOfType('s2', 'agent.spec')?.payload).toEqual({ model: 'c' });
});

// A clock a second on per append, so every event has its own ts in append order.
const ticking = () => {
  let tick = 0;
  return createEventLog({
    db: openDatabase(':memory:'),
    now: () => new Date(Date.UTC(2026, 11, 4, 9, 0, tick++)),
  });
};

test('newest walks the given types across sessions, newest first, up to the limit', () => {
  const log = ticking();
  log.append('a', { type: 'notify', payload: { level: 'info', summary: 'a1' } });
  log.append('b', { type: 'msg.assistant', payload: { text: 'b1' } });
  log.append('a', { type: 'msg.user', payload: { text: 'not asked for' } });
  log.append('a', { type: 'msg.assistant', payload: { text: 'a2' } });
  log.append('b', { type: 'notify', payload: { level: 'done', summary: 'b2' } });
  const all = log.newest({ types: ['notify', 'msg.assistant'], limit: 10 });
  expect(all.map((e) => `${e.session}${e.seq}`)).toEqual(['b2', 'a3', 'b1', 'a1']);
  const two = log.newest({ types: ['notify', 'msg.assistant'], limit: 2 });
  expect(two.map((e) => `${e.session}${e.seq}`)).toEqual(['b2', 'a3']);
});

const of = (events: { payload: unknown }[]): unknown[] => events.map((e) => e.payload);

test('newest narrows by session, by an exclusive ts bound and by a notify level', () => {
  const log = ticking();
  log.append('a', { type: 'notify', payload: { level: 'info', summary: 'early' } });
  const mid = log.append('a', { type: 'notify', payload: { level: 'blocked', summary: 'stuck' } });
  log.append('a', { type: 'msg.assistant', payload: { text: 'reply' } });
  log.append('b', { type: 'notify', payload: { level: 'blocked', summary: 'other' } });
  const types = ['notify', 'msg.assistant'] as const;
  expect(of(log.newest({ types, session: 'a', after: mid.ts, limit: 10 }))).toEqual([
    { text: 'reply' },
  ]);
  // A level filters the rows that carry one; a reply has none and is kept.
  expect(of(log.newest({ types, session: 'a', level: 'blocked', limit: 10 }))).toEqual([
    { text: 'reply' },
    { level: 'blocked', summary: 'stuck' },
  ]);
  expect(log.newest({ types: ['notify'], session: 'nobody', limit: 10 })).toEqual([]);
});

test('newest leaves out a subagent event, which is not the session speaking', () => {
  const log = ticking();
  log.append('s', { type: 'msg.assistant', payload: { text: 'sub' }, parent: 'toolu_1' });
  log.append('s', { type: 'msg.assistant', payload: { text: 'top' } });
  expect(log.newest({ types: ['msg.assistant'], limit: 10 }).map((e) => e.payload)).toEqual([
    { text: 'top' },
  ]);
});

// Each read is one range of a partial index, newest first, with no sort over the matching rows.
test('newest is served by the partial indexes, without a sort', () => {
  const db = openDatabase(':memory:');
  const plan = (sql: string, params: Record<string, string | number | null>): string[] =>
    db
      .prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .all(params)
      .map((row) => String(row['detail']));
  const params = { type: 'notify', after: '', level: null, limit: 5 };
  expect(plan(eventsReadSql.fleet, params)).toEqual([
    'SEARCH events USING INDEX events_read_fleet_v2 (type=? AND ts>?)',
  ]);
  expect(plan(eventsReadSql.session, { ...params, session: 's' })).toEqual([
    'SEARCH events USING INDEX events_read_session_v2 (session=? AND type=? AND ts>?)',
  ]);
});

const order = (events: { session: string; seq: number }[]): string[] =>
  events.map((e) => `${e.session}${String(e.seq)}`);

// Events sharing one ts come newest session first, then newest seq, as the index orders them.
test('newest breaks a tie on ts by session, then seq', () => {
  const log = createEventLog({ db: openDatabase(':memory:'), now: fixedNow });
  log.append('a', { type: 'notify', payload: { level: 'info', summary: 'a1' } });
  log.append('b', { type: 'msg.assistant', payload: { text: 'b1' } });
  log.append('a', { type: 'session.state', payload: { state: 'idle' } });
  log.append('b', { type: 'notify', payload: { level: 'info', summary: 'b2' } });
  const types = ['notify', 'msg.assistant', 'session.state'] as const;
  expect(order(log.newest({ types, limit: 10 }))).toEqual(['b2', 'b1', 'a2', 'a1']);
  expect(order(log.newest({ types, session: 'a', limit: 10 }))).toEqual(['a2', 'a1']);
});

const where = (events: { session: string; seq: number }[]) => events.map((e) => [e.session, e.seq]);

test('prHistory lists the PR events of one session or all, by session then seq', () => {
  const log = setup();
  const published = {
    provider: 'github',
    url: 'u',
    repo: 'o/r',
    identifier: '1',
    action: 'created',
  };
  const changed = { repo: 'o/r', number: 1, url: 'u', change: 'merged', headSha: 'a' };
  expect(log.prHistory()).toEqual([]);
  log.append('s2', { type: 'pr.published', payload: published });
  log.append('s1', { type: 'pr.published', payload: published });
  log.append('s1', { type: 'msg.user', payload: { text: 'hi' } });
  log.append('s1', { type: 'pr.changed', payload: changed });
  expect(where(log.prHistory())).toEqual([
    ['s1', 1],
    ['s1', 3],
    ['s2', 1],
  ]);
  expect(where(log.prHistory('s1'))).toEqual([
    ['s1', 1],
    ['s1', 3],
  ]);
});
