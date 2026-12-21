import { createAskRegistry } from '../src/create-ask-registry.ts';
import { createContextTracker } from '../src/create-context-tracker.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { createGitService } from '../src/create-git-service.ts';
import { createHeldStore } from '../src/create-held-store.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import type { Mapped } from '../src/create-session-supervisor.ts';
import { createSessionSupervisor } from '../src/create-session-supervisor.ts';
import { DaemonError } from '../src/daemon-error.ts';
import { managerControl } from '../src/manager-control.ts';
import { openDatabase } from '../src/open-database.ts';

// A manager reading a worker through a nudge sequence (ADR 0042 § 20, ADR 0046): the real
// supervisor, sequence, tracker, held store and manager read, over an in-process agent whose
// lines the test prints one by one, so a read can be taken between any two of them. The adapter
// reads each line as the mapping it carries.

// Nothing is sent to devices, and the held-write path is the one taken: the first turn ends over
// the threshold unwarned (sequence-run.ts `warns`).
const quiet = {
  emit: () => {},
  emitEphemeral: () => {},
  sequenceLimits: { stepMs: 10 * 60_000, commandMs: 30_000 },
};

export interface ReadTurnRig {
  supervisor: ReturnType<typeof createSessionSupervisor>;
  log: ReturnType<typeof createEventLog>;
  held: ReturnType<typeof createHeldStore>;
  // What the agent has been sent, in order.
  sent: string[];
  // The agent prints lines, handled in order on the supervisor's line queue; a test waits for
  // what the last one does.
  print: (...mapped: Mapped[]) => void;
  send: (text: string) => Promise<unknown>;
  read: () => Promise<{ digest: string; state: string; pending: unknown[] }>;
}

const notUsed = (): Promise<never> => Promise.reject(new DaemonError('internal', 'not used'));

type AgentProcess = ReturnType<Parameters<typeof createSessionSupervisor>[0]['spawn']>;

// Waits on the event loop, not a timer, until the check holds.
export const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const ignore = (): void => {};

const steppedAgent = (sent: string[]) => {
  let listener: (line: string) => void = ignore;
  const agent: AgentProcess = {
    send: (text) => {
      sent.push(text);
    },
    interrupt: () => {},
    onLine: (l) => {
      listener = l;
    },
    onExit: () => {},
    close: () => Promise.resolve(0),
    kill: () => {},
    stderr: () => '',
  };
  const line = (text: string): void => {
    listener(text);
  };
  return { agent, line };
};

// The stores, the worker and a manager over one database, and the tracker that marks the worker
// high after a turn over 15,000 tokens.
const stores = async (worktree: string) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const base = { title: 't', repo: worktree, base: 'HEAD', harness: 'claude' } as const;
  const branch = await createGitService().head(worktree);
  const record = sessions.create({ ...base, session: 's1', worktree, branch });
  sessions.create({ ...base, session: 'mgr', worktree: `${worktree}-mgr`, branch, manager: true });
  const settings = { reposDir: '/r', defaultHarness: 'claude' as const, contextHighTokens: 15_000 };
  const flux = { ...settings, notifyOnAsk: true, notifyOnIdle: true, notifyOnDone: true };
  const tracker = createContextTracker({ sessions, settings: { get: () => flux } });
  tracker.connect({ emitEphemeral: ignore });
  return { log, sessions, held: createHeldStore(db), record, tracker };
};

export const readTurnRig = async (worktree: string): Promise<ReadTurnRig> => {
  const { log, sessions, held, record, tracker } = await stores(worktree);
  const sent: string[] = [];
  const stepped = steppedAgent(sent);
  const supervisor = createSessionSupervisor({
    record,
    log,
    sessions,
    git: createGitService(),
    adapter: { mapLine: (line) => JSON.parse(line) as Mapped, reset: () => {} },
    spawn: () => stepped.agent,
    ...quiet,
    context: tracker,
    held,
  });
  const options = {
    asks: createAskRegistry(),
    log,
    sessions,
    supervisor: () => supervisor,
    emit: () => {},
    openSession: notUsed,
    archiveSession: notUsed,
    clearSession: notUsed,
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => [],
    held,
  };
  const print = (...mapped: Mapped[]): void => {
    for (const m of mapped) stepped.line(JSON.stringify(m));
  };
  return {
    supervisor,
    log,
    held,
    sent,
    print,
    send: (text) =>
      managerControl.handle(options, { type: 'session.send', session: 'mgr', target: 's1', text }),
    read: async () =>
      (await managerControl.handle(options, {
        type: 'session.read',
        session: 'mgr',
        target: 's1',
      })) as { digest: string; state: string; pending: unknown[] },
  };
};
