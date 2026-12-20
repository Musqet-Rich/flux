import { expect, test } from 'vitest';

import { createAskRegistry } from './create-ask-registry.ts';
import { createControlHandler } from './create-control-handler.ts';
import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import { openDatabase } from './open-database.ts';

// flux_report on the box (ADR 0063 § 4): the control socket's `report` through the real handler,
// event log and SQLite. A session with a parent logs one `report`; a top-level one is refused
// before anything is logged; a nudge sequence refuses it as it does a notify (ADR 0042 § 20).

type Supervisor = ReturnType<Parameters<typeof createControlHandler>[0]['supervisor']>;

const supervisorWith = (refusal: string | null): Supervisor => ({
  send: () => Promise.reject(new Error('unused')),
  waiting: () => {},
  interrupt: () => {},
  close: () => Promise.resolve(),
  kill: () => {},
  state: () => 'running',
  holds: () => false,
  holdsOperator: () => false,
  refusal: () => refusal,
  compact: () => Promise.resolve(),
  resume: () => Promise.resolve(),
  provenance: () => [],
  interrupted: () => false,
  unconsumed: () => false,
  compacting: () => false,
  inFlight: () => ({ turn: [], queued: [] }),
  managerCompact: () => Promise.resolve(0),
});

const setup = (refusal: string | null = null) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const base = {
    repo: '/r',
    worktree: '/w',
    branch: 'b',
    base: 'HEAD',
    harness: 'claude' as const,
  };
  sessions.create({ ...base, session: 'd', title: 'Director', manager: true, chain: true });
  sessions.create({ ...base, session: 'b1', title: 'Builder', parent: 'd' });
  sessions.create({ ...base, session: 'gone', title: 'Old lead', manager: true, chain: true });
  sessions.create({ ...base, session: 'b2', title: 'Orphan', parent: 'gone' });
  sessions.setArchived('gone', true);
  sessions.create({ ...base, session: 'b3', title: 'Lost', parent: 'nobody' });
  const emitted: string[] = [];
  const handle = createControlHandler({
    log,
    sessions,
    asks: createAskRegistry(),
    supervisor: () => supervisorWith(refusal),
    emit: (event) => {
      emitted.push(event.type);
    },
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: () => Promise.reject(new Error('unused')),
    archiveSession: () => Promise.resolve(),
    clearSession: () => Promise.reject(new Error('unused')),
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => [],
  });
  const types = (session: string): string[] =>
    log
      .read(session, 0, 50)
      .events.map((e) => e.type)
      .filter((t) => t === 'report');
  return { log, handle, emitted, types };
};

const fields = { kind: 'blocked', status: 'CI is red', needs: 'manager', next: 'wait' } as const;

test('a managed session logs one report with its typed fields, and it is broadcast', async () => {
  const { log, handle, emitted } = setup();
  await expect(handle({ type: 'report', session: 'b1', ...fields })).resolves.toEqual({});
  const reports = log.read('b1', 0, 50).events.filter((e) => e.type === 'report');
  expect(reports).toHaveLength(1);
  expect(reports[0]?.payload).toEqual(fields);
  expect(emitted).toEqual(['report']);
});

test('a top-level session is refused with a clear message, and nothing is logged', async () => {
  const { handle, emitted, types } = setup();
  await expect(handle({ type: 'report', session: 'd', ...fields })).rejects.toThrow(
    'flux_report is only for a session with a manager. This session is top-level: put your status and any question in your reply instead.',
  );
  expect(types('d')).toEqual([]);
  expect(emitted).toEqual([]);
});

// tree/has-manager.ts: an archived manager cannot be woken, so its orphan is top-level, and a
// parent the store no longer has is none.
test.each(['b2', 'b3'])('%s, whose manager is archived or gone, is refused', async (session) => {
  const { handle, types } = setup();
  await expect(handle({ type: 'report', session, ...fields })).rejects.toThrow(
    'flux_report is only for a session with a manager',
  );
  expect(types(session)).toEqual([]);
});

test('a nudge sequence refuses a report as it does a notify', async () => {
  const { handle, types } = setup('not now');
  await expect(handle({ type: 'report', session: 'b1', ...fields })).rejects.toThrow('not now');
  expect(types('b1')).toEqual([]);
});
