import { expect, test, vi } from 'vitest';

import { createAskRegistry } from '../create-ask-registry.ts';
import { createControlHandler } from '../create-control-handler.ts';
import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { openDatabase } from '../open-database.ts';
import type { SessionSupervisor } from '../supervisor-types.ts';
import { createCompactQueue } from './create-compact-queue.ts';
import { createSessionWaits } from './create-session-waits.ts';

// Lets a run's promise settle.
const settle = (): Promise<void> =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

// A manager's `/compact` to a busy session is queued (ADR 0056), through the real control handler:
// the manager is told so, the send is audited once, and the kept `/compact` runs as the session's
// state changes, while any other refusal still fails the send.

const base = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' } as const;

const busy = (session: string) => new DaemonError('conflict', `session ${session} is busy`);

const idle = (session: string) => ({
  seq: 1,
  ts: '2026-12-05T10:00:00.000Z',
  session,
  type: 'session.state' as const,
  payload: { state: 'idle' as const },
});

// `answers` says what each `managerCompact` does, in turn: a seq, or an error thrown.
const fakeSupervisor = (
  answers: (number | Error)[],
  calls: { target: string; text: string; manager: string }[],
  target: string,
): SessionSupervisor => ({
  send: () => Promise.resolve(1),
  waiting: () => {},
  interrupt: () => {},
  close: () => Promise.resolve(),
  kill: () => {},
  state: () => 'running',
  holds: () => false,
  holdsOperator: () => false,
  refusal: () => null,
  compact: () => Promise.resolve(),
  resume: () => Promise.resolve(),
  provenance: () => [],
  interrupted: () => false,
  unconsumed: () => false,
  compacting: () => false,
  inFlight: () => ({ turn: [], queued: [] }),
  managerCompact: (text, manager) => {
    calls.push({ target, text, manager });
    const answer = answers.shift() ?? 9;
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  },
});

const setup = (answers: (number | Error)[], queued = true) => {
  // Whether the operator holds s2 (ADR 0042 § 5), as the test sets it.
  const hold = { on: false };
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({ ...base, session: 'mgr', worktree: '/w/mgr', manager: true });
  sessions.create({ ...base, session: 's2', worktree: '/w/s2' });
  const waits = createSessionWaits();
  const compacts = createCompactQueue({ waits, schedule: () => ({ cancel: () => {} }) });
  const calls: { target: string; text: string; manager: string }[] = [];
  const acted: string[] = [];
  const handle = createControlHandler({
    log,
    sessions,
    asks: createAskRegistry(),
    attachments: {
      offer: () => Promise.reject(new Error('unused')),
      remove: () => Promise.resolve(),
      markSent: () => {},
    },
    supervisor: (record) => fakeSupervisor(answers, calls, record.session),
    emit: (e) => {
      if (e.type === 'manager.acted') acted.push(e.session);
    },
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: () => Promise.reject(new Error('unused')),
    archiveSession: () => Promise.resolve(),
    clearSession: () => Promise.resolve({ seq: 1 }),
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => [],
    holds: {
      refuse: () => {},
      kind: () => (hold.on ? 'send' : null),
    },
    ...(queued ? { compacts } : {}),
  });
  const send = (text: string) =>
    handle({ type: 'session.send', session: 'mgr', target: 's2', text });
  return { sessions, waits, compacts, calls, acted, send, settle, hold };
};

test('a /compact to a busy session is queued, audited, and runs at its next idle', async () => {
  const t = setup([busy('s2'), busy('s2'), 12]);
  expect(await t.send(' /compact keep the plan ')).toEqual({ queued: 'compact' });
  expect([t.acted, t.compacts.pending('s2')]).toEqual([['s2'], true]);
  t.waits.observe(idle('s2'));
  await t.settle();
  expect(t.compacts.pending('s2')).toBe(true);
  t.waits.observe(idle('s2'));
  await t.settle();
  expect(t.compacts.pending('s2')).toBe(false);
  const call = { target: 's2', text: '/compact keep the plan', manager: 'mgr' };
  expect(t.calls).toEqual([call, call, call]);
  expect(t.acted).toEqual(['s2']);
});

test('a /compact that runs at once lets go of one kept before it', async () => {
  const t = setup([busy('s2'), 5]);
  await t.send('/compact');
  expect(await t.send('/compact now')).toEqual({ seq: 5 });
  expect([t.compacts.pending('s2'), t.acted]).toEqual([false, ['s2', 's2']]);
});

test('a kept /compact for a session since archived is dropped when tried', async () => {
  const t = setup([busy('s2')]);
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  await t.send('/compact');
  t.sessions.setArchived('s2', true);
  t.waits.observe(idle('s2'));
  await t.settle();
  expect(t.compacts.pending('s2')).toBe(false);
  expect(t.calls).toHaveLength(1);
  expect(logged).toHaveBeenCalledWith(expect.stringMatching(/s2 was dropped.*s2 is archived/u));
});

test('a kept /compact the session now refuses for another reason is dropped', async () => {
  const t = setup([busy('s2'), new DaemonError('conflict', 'session s2 is down')]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await t.send('/compact');
  t.waits.observe(idle('s2'));
  await t.settle();
  expect([t.compacts.pending('s2'), t.calls.length]).toEqual([false, 2]);
});

test('with no queue, and for any refusal but busy, the send still fails', async () => {
  const none = setup([busy('s2')], false);
  await expect(none.send('/compact')).rejects.toThrow('session s2 is busy');
  const other = setup([new DaemonError('conflict', "session s2 can't compact now")]);
  await expect(other.send('/compact')).rejects.toThrow("can't compact now");
  expect([none.acted, other.acted, other.compacts.pending('s2')]).toEqual([[], [], false]);
});

test('a kept /compact waits out an operator hold on the session, then runs', async () => {
  const t = setup([busy('s2'), 7]);
  await t.send('/compact');
  t.hold.on = true;
  t.waits.observe(idle('s2'));
  await t.settle();
  expect([t.calls.length, t.compacts.pending('s2')]).toEqual([1, true]);
  t.hold.on = false;
  t.waits.observe(idle('s2'));
  await t.settle();
  expect([t.calls.length, t.compacts.pending('s2')]).toEqual([2, false]);
});

test('a kept /compact is dropped once its manager is archived', async () => {
  const t = setup([busy('s2')]);
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  await t.send('/compact');
  t.sessions.setArchived('mgr', true);
  t.waits.observe(idle('s2'));
  await t.settle();
  expect([t.calls.length, t.compacts.pending('s2')]).toEqual([1, false]);
  expect(logged).toHaveBeenCalledWith(expect.stringMatching(/mgr can no longer manage s2/u));
});
