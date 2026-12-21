import type { Ephemeral, FluxEvent } from '@flux/protocol';

import type { AskToolSpawns } from './create-ask-tool-spawns.ts';
import { createAskToolSpawns } from './create-ask-tool-spawns.ts';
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
  // Whether the session's latest agent was spawned with the ask-tool switch off
  // (create-ask-tool-spawns.ts), for the control handler's refusal.
  askWithheld: (session: string) => boolean;
  // The sessions whose running agent was spawned with the "reply is the status" line and that now
  // have a live parent, each named once (create-reply-spawns.ts, #226).
  replyLapsed: () => string[];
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
  // `ask` false starts its Flux server without flux_ask (the ask-tool switch).
  config: (session: string, role?: string, ask?: boolean, managed?: boolean) => string;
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
  // third says it is a `chain` manager (ADR 0042 § 3), whose servers drop flux_ask and add its
  // manager tools' chain parameters; the fourth, false, starts the floor without flux_ask (the
  // ask-tool switch).
  mcpConfig?: (
    session: string,
    manager: boolean,
    chain?: boolean,
    ask?: boolean,
    managed?: boolean,
  ) => string;
  // The `--settings` that installs a Claude session's agent hooks (agent-hook-settings.ts: the
  // compaction guard's and the report gate's), decided from the store at each spawn and resume;
  // undefined leaves the spawn as it always was.
  hookSettings?: (sessions: Pick<SessionStore, 'get'>, session: string) => string | undefined;
  // Records the account Claude Code is logged in as for the session, at each Claude spawn and
  // resume (account/create-account-usage.ts); absent in tests that skip it.
  claudeAccount?: (session: string) => void;
  // Environment for the agent process; the pi extension finds the daemon through it.
  env?: (session: string) => NodeJS.ProcessEnv;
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
  // The operator's ask-tool switch, read at each spawn; absent, it is on, as before the switch.
  askToolOn?: () => boolean;
}

// What each spawn reads (for-agent.ts): the pool's options plus its records of which agents got
// flux_ask and which the "reply is the status" line.
export interface SpawnOptions extends SupervisorPoolOptions {
  askTool: Pick<AskToolSpawns, 'spawned'>;
  replySpawns: Pick<ReplySpawns, 'spawned'>;
}

export const createSupervisorPool = (options: SupervisorPoolOptions): SupervisorPool => {
  const pool = new Map<string, SessionSupervisor>();
  const askTool = createAskToolSpawns({ getAskTool: options.askToolOn ?? (() => true) });
  const replySpawns = createReplySpawns();
  const spawnOptions: SpawnOptions = { ...options, askTool, replySpawns };
  // Leaves the pool at once (a restart makes a fresh one meanwhile) but stays reachable by
  // killAll until its agent is gone: a shutdown cut short mid-close must still find it.
  const leaving = new Set<SessionSupervisor>();
  const close = async (session: string): Promise<void> => {
    const existing = pool.get(session);
    pool.delete(session);
    // Before any await, so a fresh spawn made meanwhile is never forgotten. It also drops the
    // record for the old agent's close grace, and keeps it dropped if close throws: an agent
    // spawned with the switch off never had flux_ask, so only a truly stray call slips through.
    askTool.forget(session);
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
    askWithheld: askTool.withheld,
    replyLapsed: () => replySpawns.lapsed(options.sessions),
  };
};
