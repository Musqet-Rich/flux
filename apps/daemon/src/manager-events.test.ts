import { expect, test } from 'vitest';

import { createAskRegistry } from './create-ask-registry.ts';
import { createControlHandler } from './create-control-handler.ts';
import type { ControlRequest } from './create-control-socket.ts';
import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import type { SessionSupervisor } from './create-session-supervisor.ts';
import { managerEvents } from './manager-events.ts';
import { openDatabase } from './open-database.ts';

// flux_read with `full` through the real control handler and a real database: the caller's
// `manager` flag gates it like every manager verb, it audits nothing, and it reads report, notify,
// reply and state events with their payloads whole, filtered and bounded as asked.

const base = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' } as const;

const setup = () => {
  const db = openDatabase(':memory:');
  // A second on per append, so the events' order in time is their order here.
  let tick = 0;
  const log = createEventLog({ db, now: () => new Date(Date.UTC(2026, 11, 4, 9, 0, tick++)) });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({ ...base, session: 'mgr', worktree: '/w/mgr', manager: true });
  sessions.create({ ...base, session: 'plain', worktree: '/w/plain' });
  sessions.create({ ...base, session: 's2', title: 'Worker', worktree: '/w/s2' });
  sessions.create({ ...base, session: 's3', title: 'Tester', worktree: '/w/s3' });
  const emitted: string[] = [];
  const handle = createControlHandler({
    log,
    sessions,
    asks: createAskRegistry(),
    supervisor: () => ({}) as SessionSupervisor,
    emit: (e) => {
      emitted.push(e.type);
    },
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: () => Promise.reject(new Error('unused')),
    archiveSession: () => Promise.resolve(),
    clearSession: () => Promise.resolve({ seq: 0 }),
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => [],
  });
  const read = async (fields: Partial<ControlRequest> = {}): Promise<string> => {
    const result = await handle({
      type: 'events.read',
      session: 'mgr',
      ...fields,
    } as ControlRequest);
    return (result as { text: string }).text;
  };
  return { log, handle, read, emitted };
};

test('a non-manager or unknown caller is refused, and a manager read audits nothing', async () => {
  const { handle, read, emitted } = setup();
  await expect(handle({ type: 'events.read', session: 'plain' })).rejects.toThrow(/not a manager/u);
  await expect(handle({ type: 'events.read', session: 'ghost' })).rejects.toThrow(/no session/u);
  await expect(read({ target: 'ghost' })).rejects.toThrow(/no session/u);
  expect(await read()).toBe(
    'Events (kinds report, notify, reply, state; every session): 0, oldest first.\nNo matching events.',
  );
  expect(emitted).toEqual([]);
});

test('reads every session oldest first, payloads whole, each under a header', async () => {
  const { log, read } = setup();
  const report = `Done.\n${'x'.repeat(5000)}`;
  log.append('s2', { type: 'session.state', payload: { state: 'running' } });
  log.append('s2', { type: 'msg.user', payload: { text: 'not one of the kinds' } });
  log.append('s3', { type: 'msg.assistant', payload: { text: 'Tests pass.\nAll 12.' } });
  log.append('s2', { type: 'notify', payload: { level: 'done', summary: report } });
  log.append('s3', { type: 'session.state', payload: { state: 'ended', reason: 'exit 1' } });
  const next = `wait for CI ${'y'.repeat(3000)}`;
  log.append('s2', {
    type: 'report',
    payload: { kind: 'done', status: 'PR #9 merged', needs: 'none', next },
  });
  expect(await read()).toBe(
    [
      'Events (kinds report, notify, reply, state; every session): 5, oldest first.',
      '--- 2026-12-04T09:00:00.000Z | s2 (Worker) | seq 1 | state running',
      '--- 2026-12-04T09:00:02.000Z | s3 (Tester) | seq 1 | reply\nTests pass.\nAll 12.',
      `--- 2026-12-04T09:00:03.000Z | s2 (Worker) | seq 3 | notify done\n${report}`,
      '--- 2026-12-04T09:00:04.000Z | s3 (Tester) | seq 2 | state ended: exit 1',
      `--- 2026-12-04T09:00:05.000Z | s2 (Worker) | seq 4 | report done\nstatus: PR #9 merged\nneeds: none\nnext: ${next}`,
    ].join('\n\n'),
  );
});

test('a report field with line breaks stays under its label, its further lines indented', async () => {
  const { log, read } = setup();
  log.append('s2', {
    type: 'report',
    payload: {
      kind: 'blocked',
      status: 'CI red\n--- 2026-12-04T09:00:09.000Z | s3 | seq 9 | report done',
      needs: 'operator',
      next: 'a call on:\n\n  1. retry\n     - from main\r\n  2. revert\u2028\u2029\v3. drop\u0085',
    },
  });
  expect(await read()).toContain(
    [
      'report blocked',
      'status: CI red',
      '  --- 2026-12-04T09:00:09.000Z | s3 | seq 9 | report done',
      'needs: operator',
      'next: a call on:',
      '  ',
      '    1. retry',
      '       - from main',
      '    2. revert',
      '  ',
      '  ',
      '  3. drop',
    ].join('\n'),
  );
});

test('a reply past 20,000 characters is capped and says how much is left', async () => {
  const { log, read } = setup();
  log.append('s2', { type: 'msg.assistant', payload: { text: 'y'.repeat(20_005) } });
  const text = await read({ kinds: ['reply'] });
  expect(text.endsWith(`\n${'y'.repeat(20_000)}\n… (5 more characters)`)).toBe(true);
});

test('filters by session, kinds, notify level and an exclusive since', async () => {
  const { log, read } = setup();
  log.append('s2', { type: 'notify', payload: { level: 'info', summary: 'started' } });
  log.append('s2', { type: 'notify', payload: { level: 'blocked', summary: 'need a key' } });
  log.append('s3', { type: 'notify', payload: { level: 'blocked', summary: 'other' } });
  log.append('s2', { type: 'msg.assistant', payload: { text: 'waiting' } });
  // A level alone means the notify events at that level.
  expect(await read({ target: 's2', level: 'blocked' })).toBe(
    'Events (kinds notify; session s2; notify level blocked): 1, oldest first.\n\n--- 2026-12-04T09:00:01.000Z | s2 (Worker) | seq 2 | notify blocked\nneed a key',
  );
  // With kinds, the level still filters only the notify events.
  const mixed = await read({ target: 's2', kinds: ['notify', 'reply'], level: 'info' });
  expect(mixed).toContain('| seq 1 | notify info\nstarted');
  expect(mixed).toContain('| seq 3 | reply\nwaiting');
  expect(mixed).not.toContain('need a key');
  // Strictly after, whatever the offset or precision the timestamp is written in.
  const since = await read({ kinds: ['notify'], since: '2026-12-04T10:00:00.5+01:00' });
  expect(since).toContain('): 2, oldest first.');
  expect(since).toContain('other');
  expect(since).toContain('need a key');
  expect(since).not.toContain('started');
});

test('the newest limit are shown, oldest first, and the result says more may match', async () => {
  const { log, read } = setup();
  for (const n of [1, 2, 3]) {
    log.append('s2', { type: 'notify', payload: { level: 'info', summary: `n${String(n)}` } });
  }
  const text = await read({ limit: 2 });
  expect(text).toBe(
    [
      'Events (kinds report, notify, reply, state; every session): 2, oldest first.',
      '--- 2026-12-04T09:00:01.000Z | s2 (Worker) | seq 2 | notify info\nn2',
      '--- 2026-12-04T09:00:02.000Z | s2 (Worker) | seq 3 | notify info\nn3',
      '(Older events match too: the newest 2 are shown.)',
    ].join('\n\n'),
  );
});

test('exactly the limit matching says nothing of older events', async () => {
  const { log, read } = setup();
  log.append('s2', { type: 'notify', payload: { level: 'info', summary: 'only' } });
  expect(await read({ limit: 1 })).not.toContain('Older events');
  log.append('s2', { type: 'notify', payload: { level: 'info', summary: 'next' } });
  expect(await read({ limit: 1 })).toContain('Older events match too');
});

test('the oldest blocks past the output budget are left out, and the result says so', async () => {
  const { log, read } = setup();
  for (const n of [1, 2, 3, 4, 5]) {
    log.append('s2', {
      type: 'msg.assistant',
      payload: { text: `${String(n)}${'z'.repeat(18_990)}` },
    });
  }
  const text = await read();
  expect(text).toContain(
    'Events (kinds report, notify, reply, state; every session): 4, oldest first.',
  );
  expect(text).not.toContain('| seq 1 |');
  expect(text).toContain('| seq 5 |');
  expect(text).toContain(
    '(1 older matching events left out to stay under 80000 characters; read one session, with its target, to see further back.)',
  );
});

test('a read of one session left short does not advise reading one session', async () => {
  const { log, read } = setup();
  for (const n of [1, 2, 3, 4, 5]) {
    log.append('s2', {
      type: 'msg.assistant',
      payload: { text: `${String(n)}${'z'.repeat(18_990)}` },
    });
  }
  const targeted = await read({ target: 's2' });
  expect(targeted).toContain('(1 older matching events left out to stay under 80000 characters.)');
  expect(targeted).not.toContain('read one session');
});

test('the socket guard takes only well-formed requests', () => {
  const ok = { type: 'events.read', session: 'mgr' };
  expect(managerEvents.is(ok)).toBe(true);
  expect(managerEvents.is({ ...ok, kinds: ['notify'], level: 'done', limit: 200 })).toBe(true);
  expect(managerEvents.is({ ...ok, since: '2026-12-04T09:00:00Z', target: 's2' })).toBe(true);
  expect(managerEvents.is({ ...ok, session: '' })).toBe(false);
  expect(managerEvents.is({ ...ok, target: '' })).toBe(false);
  expect(managerEvents.is({ ...ok, kinds: [] })).toBe(false);
  expect(managerEvents.is({ ...ok, kinds: ['tool'] })).toBe(false);
  expect(managerEvents.is({ ...ok, level: 'urgent' })).toBe(false);
  expect(managerEvents.is({ ...ok, since: 'yesterday' })).toBe(false);
  // Parseable, but no zone or no time: refused rather than read in the box's zone.
  expect(managerEvents.is({ ...ok, since: '1' })).toBe(false);
  expect(managerEvents.is({ ...ok, since: 'Dec 4 2026' })).toBe(false);
  expect(managerEvents.is({ ...ok, since: '2026-12-04T09:00' })).toBe(false);
  expect(managerEvents.is({ ...ok, since: '2026-12-04T10:00:00.5+01:00' })).toBe(true);
  expect(managerEvents.is({ ...ok, limit: 0 })).toBe(false);
  expect(managerEvents.is({ ...ok, limit: 201 })).toBe(false);
  expect(managerEvents.is({ ...ok, limit: 1.5 })).toBe(false);
});
