import { expect, test } from 'vitest';

import { createSessionStore } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';
import { openDatabase } from './open-database.ts';

const setup = () => {
  const seqs = new Map<string, number>();
  const clock = { t: 0 };
  const now = (): Date => new Date(Date.UTC(2026, 7, 29, 10) + clock.t);
  const gone = new Set<string>();
  const store = createSessionStore({
    db: openDatabase(':memory:'),
    lastSeq: (session) => seqs.get(session) ?? 0,
    now,
    worktreeExists: (path) => !gone.has(path),
  });
  return { store, seqs, clock, gone };
};

const input = {
  session: 's1',
  title: 'Fix login',
  repo: '/repos/app',
  worktree: '/repos/app/.flux/s1',
  branch: 'flux/fix-login',
  base: 'abc123',
  harness: 'claude' as const,
};

test('create returns the full record with defaults', () => {
  const { store } = setup();
  expect(store.create(input)).toEqual({
    ...input,
    agentSessionId: null,
    state: 'idle',
    archived: false,
    lastSeq: 0,
    createdAt: '2026-08-29T10:00:00.000Z',
    updatedAt: '2026-08-29T10:00:00.000Z',
  });
});

test('list gives summaries, newest first, archived ones flagged with their worktree', () => {
  const { store, seqs, clock, gone } = setup();
  store.create(input);
  clock.t = 1000;
  store.create({ ...input, session: 's2', title: 'Second' });
  store.create({ ...input, session: 's3', title: 'Archived', worktree: '/gone' });
  clock.t = 2000;
  store.setArchived('s3', true);
  gone.add('/gone');
  seqs.set('s1', 7);
  const list = store.list();
  expect(list.map((s) => s.session)).toEqual(['s3', 's2', 's1']);
  expect(list[0]).toMatchObject({ archived: true, worktreeExists: false });
  expect(list[2]).toEqual({
    session: 's1',
    title: 'Fix login',
    repo: '/repos/app',
    branch: 'flux/fix-login',
    worktree: '/repos/app/.flux/s1',
    harness: 'claude',
    state: 'idle',
    lastSeq: 7,
    createdAt: '2026-08-29T10:00:00.000Z',
    updatedAt: '2026-08-29T10:00:00.000Z',
    archived: false,
    worktreeExists: true,
  });
});

test('setters update the row and bump updatedAt', () => {
  const { store, clock } = setup();
  store.create(input);
  clock.t = 5000;
  store.setState('s1', 'running');
  store.setAgentSessionId('s1', 'agent-uuid');
  store.setTitle('s1', 'Renamed');
  expect('head' in store.get('s1')).toBe(false);
  store.setHead('s1', 'fix/other');
  const record = store.get('s1');
  expect(record.state).toBe('running');
  expect(record.agentSessionId).toBe('agent-uuid');
  expect(record.title).toBe('Renamed');
  // The created branch stays; the summary shows where HEAD is.
  expect(record).toMatchObject({ branch: 'flux/fix-login', head: 'fix/other' });
  expect(store.list().find((s) => s.session === 's1')).toMatchObject({
    branch: 'flux/fix-login',
    head: 'fix/other',
  });
  expect(record.updatedAt).toBe('2026-08-29T10:00:05.000Z');
  store.setState('s1', 'waiting_user');
  expect(store.get('s1').state).toBe('waiting_user');
  store.setState('s1', 'ended');
  expect(store.get('s1').state).toBe('ended');
  store.setAgentSessionId('s1', null);
  expect(store.get('s1').agentSessionId).toBeNull();
});

test('unknown sessions raise not_found', () => {
  const { store } = setup();
  expect(() => store.get('nope')).toThrow(DaemonError);
  expect(() => {
    store.setState('nope', 'idle');
  }).toThrow(DaemonError);
});

test('tolerates unknown harness and state values from older rows', () => {
  const { store } = setup();
  store.create({ ...input, harness: 'pi' });
  expect(store.get('s1').harness).toBe('pi');
  const db = openDatabase(':memory:');
  const other = createSessionStore({ db, lastSeq: () => 0 });
  db.exec(
    "INSERT INTO sessions (session, title, repo, worktree, branch, base, agent, state, created_at, updated_at) VALUES ('x', 't', '/r', '/w', 'b', 'base', 'future-agent', 'future-state', 'now', 'now')",
  );
  expect(other.get('x').harness).toBe('claude');
  expect(other.get('x').state).toBe('idle');
});

test('persists model and effort and omits them when unset', () => {
  const { store } = setup();
  store.create({ ...input, session: 'm1', model: 'opus', effort: 'high' });
  expect(store.get('m1')).toMatchObject({ model: 'opus', effort: 'high' });
  store.create({ ...input, session: 'm2' });
  const bare = store.get('m2');
  expect('model' in bare).toBe(false);
  expect('effort' in bare).toBe(false);
});

test('persists the resolved role and reads it back across a reopen, absent when unset', () => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0 });
  store.create({ ...input, session: 'r1', role: 'You write terse TypeScript.' });
  store.create({ ...input, session: 'r2' });
  // The role is daemon-internal, on the record, not on the wire summary.
  expect(store.get('r1').role).toBe('You write terse TypeScript.');
  expect('role' in store.get('r2')).toBe(false);
  expect(store.list().some((s) => 'role' in s)).toBe(false);
  const reopened = createSessionStore({ db, lastSeq: () => 0 });
  expect(reopened.get('r1').role).toBe('You write terse TypeScript.');
});

test('persists the resolved tool policy as JSON and re-reads it across a restart', () => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0 });
  store.create({ ...input, session: 't1', tools: { mode: 'deny', list: ['Bash', 'Edit'] } });
  store.create({ ...input, session: 't2', tools: { mode: 'none' } });
  store.create({ ...input, session: 't3' });
  expect(store.get('t1').tools).toEqual({ mode: 'deny', list: ['Bash', 'Edit'] });
  expect(store.get('t2').tools).toEqual({ mode: 'none' });
  expect('tools' in store.get('t3')).toBe(false);
  // Daemon-internal: never on the wire summary.
  expect(store.list().some((s) => 'tools' in s)).toBe(false);
  // A fresh store over the same file re-spawns identically.
  const reopened = createSessionStore({ db, lastSeq: () => 0 });
  expect(reopened.get('t1').tools).toEqual({ mode: 'deny', list: ['Bash', 'Edit'] });
  expect(reopened.get('t2').tools).toEqual({ mode: 'none' });
});

test('persists the manager flag and re-reads it across a restart, absent when off', () => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0 });
  store.create({ ...input, session: 'boss', manager: true });
  store.create({ ...input, session: 'worker' });
  expect(store.get('boss').manager).toBe(true);
  expect('manager' in store.get('worker')).toBe(false);
  // On the wire summary for the tree's "Make a Lead under…" (ADR 0042 § 17), absent when off.
  expect(store.list().filter((s) => 'manager' in s)).toMatchObject([
    { session: 'boss', manager: true },
  ]);
  // The authorisation check rests on this surviving a restart.
  const reopened = createSessionStore({ db, lastSeq: () => 0 });
  expect(reopened.get('boss').manager).toBe(true);
  expect('manager' in reopened.get('worker')).toBe(false);
});

test('records the opener, re-reads it across a restart, and leaves it absent when unset', () => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0 });
  store.create({ ...input, session: 'child', opener: 'boss' });
  store.create({ ...input, session: 'own' });
  expect(store.get('child').opener).toBe('boss');
  expect('opener' in store.get('own')).toBe(false);
  // Daemon-internal (ADR 0042 § 9): never on the wire summary.
  expect(store.list().some((s) => 'opener' in s)).toBe(false);
  expect(createSessionStore({ db, lastSeq: () => 0 }).get('child').opener).toBe('boss');
});

test('persists the tree fields across a restart and lists them only when set (ADR 0042 § 1)', () => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0 });
  store.create({ ...input, session: 'director', manager: true, chain: true });
  store.create({ ...input, session: 'builder', parent: 'director' });
  store.create({ ...input, session: 'flat' });
  db.prepare("UPDATE sessions SET down = 1 WHERE session = 'director'").run();
  const reopened = createSessionStore({ db, lastSeq: () => 0 });
  const listed = new Map(reopened.list().map((s) => [s.session, s]));
  expect(listed.get('director')).toMatchObject({ chain: true, down: true });
  expect(listed.get('director')).not.toHaveProperty('parent');
  expect(listed.get('builder')).toMatchObject({ parent: 'director' });
  expect(listed.get('builder')).not.toHaveProperty('chain');
  for (const key of ['parent', 'chain', 'down']) {
    expect(listed.get('flat')).not.toHaveProperty(key);
    expect(reopened.get('flat')).not.toHaveProperty(key);
  }
});

test('reads a stored tool policy that no longer parses as none, not a failure', () => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0 });
  db.exec(
    "INSERT INTO sessions (session, title, repo, worktree, branch, base, agent, tools, state, created_at, updated_at) VALUES ('bad', 't', '/r', '/w', 'b', 'base', 'claude', 'not json', 'idle', 'now', 'now')",
  );
  expect('tools' in store.get('bad')).toBe(false);
});

test('the effort set in-band replaces the configured one and is refused for no session', () => {
  const { store } = setup();
  store.create({ ...input, session: 'e1', effort: 'high' });
  store.setEffort('e1', 'medium');
  expect(store.get('e1').effort).toBe('medium');
  expect(store.list().find((s) => s.session === 'e1')?.effort).toBe('medium');
  expect(() => {
    store.setEffort('nope', 'low');
  }).toThrow('no session nope');
});

test('a restart sets the model and effort for every later spawn, or clears one to the default', () => {
  const { store } = setup();
  store.create({ ...input, session: 'r1', model: 'opus', effort: 'high' });
  store.setModel('r1', 'sonnet');
  store.setEffort('r1', null);
  expect(store.get('r1')).toMatchObject({ model: 'sonnet' });
  expect(store.get('r1')).not.toHaveProperty('effort');
  expect(store.list().find((s) => s.session === 'r1')).not.toHaveProperty('effort');
  store.setModel('r1', null);
  expect(store.get('r1')).not.toHaveProperty('model');
  expect(() => {
    store.setModel('nope', 'opus');
  }).toThrow('no session nope');
});

// A Tailscale Serve address on its own port, the main case (ADR 0044).
const servedUrl = 'https://box.tail1234.ts.net:5173';

test('the Preview URL persists across a restart, lists only when set, and null clears it', () => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0 });
  store.create(input);
  expect(store.list()[0]).not.toHaveProperty('previewUrl');
  store.setPreview('s1', servedUrl);
  const reopened = createSessionStore({ db, lastSeq: () => 0 });
  expect(reopened.list()[0]).toMatchObject({ previewUrl: servedUrl });
  expect(reopened.get('s1').previewUrl).toBe(servedUrl);
  reopened.setPreview('s1', null);
  expect(reopened.list()[0]).not.toHaveProperty('previewUrl');
  expect(() => {
    reopened.setPreview('nope', servedUrl);
  }).toThrow('no session nope');
  expect(() => {
    reopened.setPreview('s1', 'javascript:alert(1)');
  }).toThrow(expect.objectContaining({ code: 'bad_params' }));
});

test('the meter flag persists across a restart, lists only when on, and leaves updatedAt', () => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0 });
  store.create(input);
  const before = store.get('s1').updatedAt;
  store.setMeter('s1', true);
  const reopened = createSessionStore({ db, lastSeq: () => 0 });
  expect(reopened.list()[0]).toMatchObject({ meter: true, updatedAt: before });
  reopened.setMeter('s1', false);
  expect(reopened.get('s1')).not.toHaveProperty('meter');
  expect(() => {
    reopened.setMeter('nope', true);
  }).toThrow('no session nope');
});

test('the deleted mark persists across a restart, lists only when set, and an unarchive clears it', () => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0 });
  store.create(input);
  expect(store.list()[0]).not.toHaveProperty('deleted');
  store.setArchived('s1', true, true);
  const reopened = createSessionStore({ db, lastSeq: () => 0 });
  expect(reopened.list()[0]).toMatchObject({ archived: true, deleted: true });
  expect(reopened.get('s1').deleted).toBe(true);
  // A later plain archive keeps the mark; only an unarchive clears it.
  reopened.setArchived('s1', true);
  expect(reopened.get('s1').deleted).toBe(true);
  reopened.setArchived('s1', false);
  expect(reopened.list()[0]).not.toHaveProperty('deleted');
  expect(reopened.get('s1')).not.toHaveProperty('deleted');
  expect(() => {
    reopened.setArchived('nope', true, true);
  }).toThrow('no session nope');
});
