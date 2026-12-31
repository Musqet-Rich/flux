import type { Ephemeral, FluxEvent } from '@flux/protocol';

import type { CommentStore } from './create-comment-store.ts';
import type { ContextTracker } from './create-context-tracker.ts';
import type { EventLog } from './create-event-log.ts';
import type { GitService } from './create-git-service.ts';
import type { ReplySpawns } from './create-reply-spawns.ts';
import { createReplySpawns } from './create-reply-spawns.ts';
import type { SessionRecord, SessionStore } from './create-session-store.ts';
import type { SessionSupervisor, SupervisorOptions } from './create-session-supervisor.ts';
import { createSessionSupervisor } from './create-session-supervisor.ts';
import { forAgent } from './for-agent.ts';

// One supervisor per live session, created on first use and closed on archive, restart or stop.
// The session's harness picks the adapter pair (for-agent.ts): ADR 0007 claude, ADR 0016 pi,
// ADR 0027 opencode.

export interface SupervisorPool {
  get: (record: SessionRecord) => SessionSupervisor;
  // The session's supervisor if it has one, never creating it.
  peek: (session: string) => SessionSupervisor | undefined;
  close: (session: string) => Promise<void>;
  closeAll: () => Promise<void>;
  // Every agent's group SIGKILLed now, for a shutdown that cannot wait for closeAll.
  killAll: () => void;
  // The sessions whose running agent was spawned with the "reply is the status" line and that now
  // have a live parent, each named once (create-reply-spawns.ts, #226).
  replyLapsed: () => string[];
  // Whether any session has a supervisor now, so the process registry samples (ADR 0063 § 14).
  running: () => boolean;
}

export interface PiOptions {
  command?: string;
  // Where pi keeps its session files; the Flux session id names each one.
  sessionDir: string;
  extension?: string;
  provider?: string;
  model?: string;
}

export interface OpencodeOptions {
  command?: string;
  // Writes the per-session opencode config (tools floor + role, ADR 0027 § 4/§ 5) under the flux
  // data dir and returns its path for `OPENCODE_CONFIG`; nothing is written into the worktree.
  // `managed` starts its Flux server with flux_report (ADR 0063 § 4).
  config: (session: string, role?: string, managed?: boolean) => string;
}

export interface SupervisorPoolOptions {
  log: EventLog;
  sessions: SessionStore;
  git: GitService;
  claudeCommand?: string;
  // The agent's config directory, where its transcripts are read for the running spec's
  // effort (ADR 0028); the daemon's `claudeDir`, a scratch directory in tests.
  claudeDir: string;
  pi?: PiOptions;
  opencode?: OpencodeOptions;
  // Path of the per-session MCP config injecting the Flux tools (ADR 0008); a manager session
  // (ADR 0025) also gets the `flux-manager` server, so the second argument carries that flag; the
  // third says the session has a manager (ADR 0063 § 4), whose floor lists flux_report.
  mcpConfig?: (session: string, manager: boolean, managed?: boolean) => string;
  // The `--settings` that installs a Claude session's agent hooks (agent-hook-settings.ts: the
  // compaction guard's and the report gate's), decided from the store at each spawn and resume;
  // undefined leaves the spawn as it always was.
  hookSettings?: (sessions: Pick<SessionStore, 'get'>, session: string) => string | undefined;
  // Where each Claude start's `--settings` file is written (claude/start-settings.ts).
  settingsDir?: string;
  // Records the account Claude Code is logged in as for the session, at each Claude spawn and
  // resume (account/create-account-usage.ts); absent in tests that skip it.
  claudeAccount?: (session: string) => void;
  // Environment for the agent process; the pi extension finds the daemon through it.
  env?: (session: string) => NodeJS.ProcessEnv;
  // The manual file the daemon writes at start (help/manual-file.ts), named in each role card;
  // absent in tests that skip it.
  manual?: string;
  // The chain gate's override (chain-gate.ts), for the role card.
  chainGate?: boolean;
  emit: (event: FluxEvent) => void;
  emitEphemeral: (message: Ephemeral) => void;
  // Context size (ADR 0042 § 20), handed to every supervisor; absent in tests that skip it.
  context?: ContextTracker;
  // Held writes and the nudge sequence (ADR 0042 § 20), with the comments a dropped one carried.
  held?: NonNullable<SupervisorOptions['held']>;
  comments?: Pick<CommentStore, 'unmark'>;
  // The box's settings, read by each supervisor's session meter (supervisor-meter.ts).
  settings?: NonNullable<SupervisorOptions['settings']>;
  // How patiently an agent is closed (close-child.ts); the daemon's shutdown budget rests on it.
  closeGraceMs?: number;
  router?: NonNullable<SupervisorOptions['router']>;
  waits?: NonNullable<SupervisorOptions['waits']>;
}

// What each spawn reads (for-agent.ts): the pool's options plus its record of which agents got
// the "reply is the status" line.
export interface SpawnOptions extends SupervisorPoolOptions {
  replySpawns: Pick<ReplySpawns, 'spawned'>;
}

export const createSupervisorPool = (options: SupervisorPoolOptions): SupervisorPool => {
  const pool = new Map<string, SessionSupervisor>();
  const replySpawns = createReplySpawns();
  const spawnOptions: SpawnOptions = { ...options, replySpawns };
  // Leaves the pool at once (a restart makes a fresh one meanwhile) but stays reachable by
  // killAll until its agent is gone: a shutdown cut short mid-close must still find it.
  const leaving = new Set<SessionSupervisor>();
  const close = async (session: string): Promise<void> => {
    const existing = pool.get(session);
    pool.delete(session);
    // Before any await, so a fresh spawn made meanwhile is never forgotten.
    replySpawns.forget(session);
    if (!existing) return;
    leaving.add(existing);
    await existing.close();
    leaving.delete(existing);
  };
  return {
    get: (record) => {
      const existing = pool.get(record.session);
      if (existing) return existing;
      const created = createSessionSupervisor({
        ...options,
        record,
        ...forAgent(spawnOptions, record),
      });
      pool.set(record.session, created);
      return created;
    },
    peek: (session) => pool.get(session),
    close,
    closeAll: async () => {
      await Promise.all([...pool.keys()].map((session) => close(session)));
    },
    killAll: () => {
      for (const supervisor of [...pool.values(), ...leaving]) supervisor.kill();
    },
    replyLapsed: () => replySpawns.lapsed(options.sessions),
    running: () => pool.size > 0,
  };
};
