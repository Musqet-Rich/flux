import type { FluxEvent } from '@flux/protocol';

import { createReportStore } from '../src/chain-floor/create-report-store.ts';
import { createControlHandler } from '../src/create-control-handler.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import type { SessionRecord } from '../src/create-session-store.ts';
import type { SessionSupervisor } from '../src/create-session-supervisor.ts';
import { openDatabase } from '../src/open-database.ts';

// The manager verbs driven through the real control handler: a manager lists, reads, sends to,
// renames and archives other sessions. `mgr` opened `kid`; `other` is a manager that opened
// nothing; `own` is a session the operator opened.

const base = {
  title: 't',
  repo: '/r',
  branch: 'b',
  base: 'HEAD',
  harness: 'claude' as const,
};

const unused = (): Promise<never> => Promise.reject(new Error('unused'));
const unrenamed = (): string => {
  throw new Error('unused');
};

// `holds` makes every send held, as while a session saves its notes and compacts (ADR 0042 § 20).
const fakeSupervisor =
  (sends: string[], holds: boolean) =>
  (record: SessionRecord): SessionSupervisor => ({
    send: (text) => {
      sends.push(`${record.session}: ${text}`);
      return Promise.resolve(1);
    },
    interrupt: () => {},
    close: () => Promise.resolve(),
    kill: () => {},
    state: () => 'idle',
    holds: () => holds,
    holdsOperator: () => false,
    refusal: () => null,
    toolCalled: () => ({ sinceWarning: null, overDeny: false }),
    resume: () => Promise.resolve(),
    provenance: () => [],
    interrupted: () => false,
    unconsumed: () => false,
    inFlight: () => ({ turn: [], queued: [] }),
    managerCompact: () => Promise.resolve(0),
  });

interface Harness {
  handle: ReturnType<typeof createControlHandler>;
  log: ReturnType<typeof createEventLog>;
  sessions: ReturnType<typeof createSessionStore>;
  reports: ReturnType<typeof createReportStore>;
  sends: string[];
  emitted: FluxEvent[];
}

// `gate` is the chain gate (ADR 0042 § 1), open unless a test shuts it.
type Options = Parameters<typeof createControlHandler>[0];

// `operatorHolds`: the operator holds (ADR 0042 § 5) the handler checks, made over its stores.
// `rename`: the rename op over the harness's stores and emit; absent, a rename is not expected.
interface HarnessOptions {
  rename?: (
    sessions: Options['sessions'],
    log: Options['log'],
    emit: Options['emit'],
  ) => Options['renameSession'];
  holds?: boolean;
  gate?: boolean;
  operatorHolds?: (
    db: ReturnType<typeof openDatabase>,
    sessions: Options['sessions'],
  ) => NonNullable<Options['holds']>;
}

export const controlHarness = (opts: HarnessOptions = {}): Harness => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({ ...base, session: 'mgr', worktree: '/w/mgr', manager: true });
  sessions.create({ ...base, session: 'other', worktree: '/w/other', manager: true });
  sessions.create({ ...base, session: 'kid', worktree: '/w/kid', opener: 'mgr' });
  sessions.create({ ...base, session: 'own', worktree: '/w/own' });
  const reports = createReportStore(db);
  const sends: string[] = [];
  const emitted: FluxEvent[] = [];
  const emit = (event: FluxEvent): void => {
    emitted.push(event);
  };
  const handle = createControlHandler({
    log,
    sessions,
    reports,
    supervisor: fakeSupervisor(sends, opts.holds === true),
    emit,
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: unused,
    archiveSession: () => Promise.resolve(),
    clearSession: () => Promise.resolve({ seq: 1 }),
    renameSession: opts.rename?.(sessions, log, emit) ?? unrenamed,
    getAgents: () => [],
    chainOpen: () => opts.gate ?? true,
    ...(opts.operatorHolds === undefined ? {} : { holds: opts.operatorHolds(db, sessions) }),
  });
  return { handle, log, sessions, reports, sends, emitted };
};
