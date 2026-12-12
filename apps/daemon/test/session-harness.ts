import type { Ephemeral, FluxEvent } from '@flux/protocol';
import { fileURLToPath } from 'node:url';

import { claudeAdapter } from '../src/claude/claude-adapter.ts';
import type { AgentProcess } from '../src/claude/spawn-claude.ts';
import { spawnClaude } from '../src/claude/spawn-claude.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { createGitService } from '../src/create-git-service.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import type {
  AgentAdapter,
  SessionSupervisor,
  SpawnRequest,
  SupervisorOptions,
} from '../src/create-session-supervisor.ts';
import { createSessionSupervisor } from '../src/create-session-supervisor.ts';
import type { EventLog } from '../src/create-event-log.ts';
import type { SessionRecord, SessionStore } from '../src/create-session-store.ts';
import { openDatabase } from '../src/open-database.ts';
import { tempWorktree } from './temp-worktree.ts';

// Everything real on this side of the process boundary, the fake agent on the other.

const fake = fileURLToPath(new URL('./fake-claude.ts', import.meta.url));
const fixture = fileURLToPath(
  new URL('./fixtures/claude/session-two-turns.jsonl', import.meta.url),
);

// The fake agent, spawned the way the pool spawns Claude, every request and process kept.
const spawner =
  (h: Pick<SessionHarness, 'spawns' | 'agents'>, command: string, extraEnv: NodeJS.ProcessEnv) =>
  (request: SpawnRequest): AgentProcess => {
    h.spawns.push(request);
    const agent = spawnClaude({
      cwd: request.cwd,
      command,
      ...(request.resume === undefined ? {} : { resume: request.resume }),
      env: { ...process.env, FLUX_FAKE_FIXTURE: fixture, ...extraEnv },
      // exit-grace.ts's grace, written out because this file is at its import limit.
      close: { graceMs: 8000 },
    });
    h.agents.push(agent);
    return agent;
  };

export interface SessionHarness {
  supervisor: SessionSupervisor;
  log: EventLog;
  sessions: SessionStore;
  emitted: FluxEvent[];
  ephemeral: Ephemeral[];
  spawns: SpawnRequest[];
  // Every process spawned, for a test that must see one exit.
  agents: AgentProcess[];
  worktree: string;
  // A scratch stand-in for the agent's `~/.claude` (never created), so the transcript read
  // stays off the developer's own; a test plants a transcript under it to be found.
  configDir: string;
  // A fresh supervisor over the stored record, the way the pool makes one after a close.
  reopen: () => SessionSupervisor;
  db: ReturnType<typeof openDatabase>;
}

// What the nudge sequence needs (ADR 0042 § 20), built over the harness's own database, and the
// session meter's settings and clock (supervisor-meter.ts).
export type NudgeParts = (
  db: ReturnType<typeof openDatabase>,
) => Pick<
  SupervisorOptions,
  | 'held'
  | 'comments'
  | 'sequenceLimits'
  | 'settleMs'
  | 'settings'
  | 'now'
  | 'waits'
  | 'interruptGraceMs'
>;

// On the worktree's own branch, as a created session is, so the supervisor's check of HEAD
// after a turn finds nothing moved unless a test moved it.
const createRecord = async (sessions: SessionStore, worktree: string): Promise<SessionRecord> =>
  sessions.create({
    session: 's1',
    title: 't',
    repo: worktree,
    worktree,
    branch: await createGitService().head(worktree),
    base: 'HEAD',
    harness: 'claude',
  });

// Each event the supervisor emits is kept, and handed to `observe` when a test gives one.
const fanOut =
  (emitted: FluxEvent[], observe?: (event: FluxEvent) => void) =>
  (event: FluxEvent): void => {
    emitted.push(event);
    observe?.(event);
  };

// `adapter` replaces the real Claude read side, for tests of what the supervisor does with a
// mapping the fixtures cannot produce; `command` replaces the fixture-replaying fake; `context`
// is built over the harness's own session store, for the context tests (ADR 0042 § 20); `nudge`
// hands the supervisor the held-write store too, so a session over a threshold is nudged;
// `observe` is handed each event the supervisor emits, as the daemon's fan-out would be.
// The fake hangs a turn before its first line, so a test interrupting one hands a short
// `interruptGraceMs` through `nudge`: the stop waits that long for the turn to open
// (supervisor-interrupt.ts). An opened turn is stopped at once either way.
export const sessionHarness = async (
  extraEnv: NodeJS.ProcessEnv = {},
  adapter?: AgentAdapter,
  command = fake,
  context?: (sessions: SessionStore) => NonNullable<SupervisorOptions['context']>,
  nudge?: NudgeParts,
  observe?: (event: FluxEvent) => void,
): Promise<SessionHarness> => {
  const worktree = await tempWorktree();
  // A sibling of the worktree, never made: the transcript read finds nothing there unless a
  // test plants a file, and nothing lands in the worktree's git status.
  const configDir = `${worktree}-claude`;
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const record = await createRecord(sessions, worktree);
  const emitted: FluxEvent[] = [];
  const ephemeral: Ephemeral[] = [];
  const spawns: SpawnRequest[] = [];
  const agents: AgentProcess[] = [];
  const tracker = context?.(sessions);
  const parts = nudge?.(db) ?? {};
  const build = (r: typeof record): SessionSupervisor =>
    createSessionSupervisor({
      record: r,
      log,
      sessions,
      git: createGitService(),
      adapter: adapter ?? claudeAdapter(worktree, { configDir }),
      spawn: spawner({ spawns, agents }, command, extraEnv),
      emit: fanOut(emitted, observe),
      emitEphemeral: (message) => void ephemeral.push(message),
      ...(tracker === undefined ? {} : { context: tracker }),
      ...parts,
    });
  const reopen = (): SessionSupervisor => build(sessions.get(record.session));
  return {
    supervisor: build(record),
    log,
    sessions,
    emitted,
    ephemeral,
    spawns,
    agents,
    worktree,
    configDir,
    reopen,
    db,
  };
};
