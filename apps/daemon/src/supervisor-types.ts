import type { Ephemeral, FluxEvent, FluxSettings, SessionState } from '@flux/protocol';

import type { AgentProcess } from './claude/spawn-claude.ts';
import type { CommentStore } from './create-comment-store.ts';
import type { ContextTracker } from './create-context-tracker.ts';
import type { EventInput, EventLog } from './create-event-log.ts';
import type { GitService } from './create-git-service.ts';
import type { HeldStore } from './create-held-store.ts';
import type { SessionRecord, SessionStore } from './create-session-store.ts';
import type { PromptInput } from './render-prompt.ts';
import type { SequenceLimits } from './sequence-run.ts';

// The session supervisor's types (create-session-supervisor.ts), kept apart so the supervisor
// stays readable; it re-exports them for the adapters that already import them from there.

// The reply shape is named through the prompt's input rather than imported from render-reply.ts
// to stay inside the per-file import budget.
export type Reply = NonNullable<PromptInput['reply']>;

export interface SpawnRequest {
  cwd: string;
  session: string;
  resume?: string;
  // The effort to ask for: the session's configured one (ADR 0023 § 3) until the operator sets
  // another in-band (ADR 0031), kept on the record so every later spawn asks for it too.
  effort?: string;
}

// What one agent line means to the supervisor, whichever agent produced it.
export interface Mapped {
  events: EventInput[];
  delta?: string;
  agentSessionId?: string;
  running?: boolean;
  turnEnded?: boolean;
  // The turn ended on an error (an API error, a usage limit): a nudge sequence's compaction that
  // ends so is errored, not failed (ADR 0042 § 20).
  turnError?: boolean;
  filesChanged?: boolean;
  // Ephemeral signals (protocol.md § 6): the thinking indicator and a git state change.
  thinking?: { active: boolean; estimatedTokens?: number };
  vcsChanged?: string;
  // The prompt size of one model call and the model that took it, for the status bar's context
  // reading. The supervisor names the window (context-window.ts); the mappers stay pure.
  context?: { tokens: number; model: string };
  // A successful main-agent compaction (ADR 0042 § 20), with the size after it when the harness
  // says; the next reading is the real post-compaction size.
  compacted?: { postTokens?: number };
  // A main-agent compaction is running or reported its result, whether or not it succeeded: the
  // turn is a `/compact` turn, not one the harness started (ADR 0042 § 20).
  compacting?: boolean;
  // A turn's first line (Claude's `init`, once per turn), and a line that shows one on its way (a
  // hook starting), for telling which turn is whose (supervisor-turns.ts, ADR 0042 § 20).
  turnStart?: boolean;
  hookStarted?: boolean;
  // A write's text echoed back as the harness reads it (Claude's `--replay-user-messages`): read
  // while a turn runs, a pending write with that text was folded into it (supervisor-turns.ts).
  echoed?: string;
  // What the agent says it is running, whenever it says so (protocol.md § 5 `agent.spec`); the
  // supervisor logs it when it differs from the last one logged, so the mappers need no memory.
  spec?: RunningSpec;
  // An effort the operator set in-band and the agent confirmed (ADR 0031): the supervisor keeps
  // it on the record, so the next spawn, whatever its cause, asks for it.
  chosen?: { effort: string };
}

export interface RunningSpec {
  model: string;
  effort?: string;
}

export interface AgentAdapter {
  // Null for a line that is not JSON; the supervisor drops those.
  mapLine: (line: string) => Mapped | null;
  // Forget in-flight state when the process is gone.
  reset: () => void;
}

// A stored attachment as the message carries it: what the log records plus where it is.
export interface AttachedRecord {
  id: string;
  name: string;
  mime: string;
  size: number;
  path: string;
}

// Who wrote a message: the operator from a device, a manager (its session, ADR 0025), a wake (ADR
// 0042 § 4), a change to a PR it is subscribed to (ADR 0063 § 7, the `pr` source), a local script's
// `flux send` (ADR 0059, the `script` source), the message a child that resumes itself is sent after
// a self-update (ADR 0048 § 6, `update`), or anything else (the daemon's own sends, `self`).
// An operator write marks its turn, so a red crossing in it is not pushed to the phone of someone
// already at the session (ADR 0042 § 20).
export type SendFrom =
  | 'operator'
  | 'other'
  | 'wake'
  | 'pr'
  | 'script'
  | 'update'
  | { manager: string };

// What the control handler may be refused during a nudge sequence (ADR 0042 § 20): the agent's
// report, choices and push, and a plain manager's send, open and close.
export type SequenceTool = 'report' | 'choices' | 'push' | 'manager';

// Queued inbox entries riding along with an operator write (ADR 0042 § 7): their wake text, and
// what settles them when the write fails before it reaches the agent.
export interface RideAlong {
  text: string;
  failed: () => void;
}

// One logged write and its source (`operator`, `manager:<session>`, `wake` or `self`, as turn
// provenance names them), for a manager's read (ADR 0046).
export interface WriteRef {
  seq: number;
  source: string;
}

// A nudge sequence's step the session is on (ADR 0042 § 20): the notes turn or the compaction,
// with the step's own `msg.user` row. The box sends a step with no write of its own, so a
// manager's read names it from here (ADR 0046).
export interface StepRef {
  kind: 'notes' | 'compaction';
  seq: number;
  // A manager's `/compact` (ADR 0042 § 20): the manager that sent it, its row the step's own.
  manager?: string;
  // Not yet running: it waits behind a turn the harness started (create-context-sequence.ts).
  queued?: true;
}

// The writes the running turn is on (its own and those folded into it) and those waiting for a
// turn of their own, oldest first (turn-provenance.ts), and the sequence's step when it is on one.
export interface InFlight {
  turn: WriteRef[];
  queued: WriteRef[];
  step?: StepRef;
}

export interface SessionSupervisor {
  // `comments` are the review comments sent with it, their ids in `commentIds`;
  // `reply` is the message this one answers, already read from the log by the caller;
  // `attachments` are the files stored for it (create-attachment-store.ts); `draftOf` the dropped
  // held write it resends (ADR 0042 § 20); `ride`, asked for the queued inbox entries that ride
  // along with an operator write starting a turn of its own (ADR 0042 § 7): their wake text.
  send: (
    text: string,
    comments?: PromptInput['comments'],
    commentIds?: string[],
    reply?: Reply | null,
    attachments?: AttachedRecord[],
    from?: SendFrom,
    draftOf?: number,
    ride?: () => RideAlong | null,
  ) => Promise<number>;
  interrupt: () => void;
  close: () => Promise<void>;
  // The agent's group is SIGKILLed now, nothing awaited (a shutdown that cannot wait).
  kill: () => void;
  state: () => SessionState;
  // The compaction sequence (ADR 0063 § 6): whether the message at `seq` is held, whether an
  // operator write is, why a tool is refused now (null when it is not), and, after a self-update,
  // delivering the writes a stopped daemon held.
  holds: (seq: number) => boolean;
  holdsOperator: () => boolean;
  refusal: (tool: SequenceTool) => string | null;
  // A tool call the compaction guard checks (ADR 0063 § 6.5, compaction-guard/check-tool.ts).
  toolCalled: () => { sinceWarning: number | null; overDeny: boolean };
  // A manager's `/compact` (ADR 0042 § 20), with its focus: tagged `self`, refused with `conflict`
  // unless the session is idle with nothing waiting, and sent as a compaction step, so writes that
  // arrive during it are held until it ends. Returns the row's seq.
  managerCompact: (text: string, manager: string) => Promise<number>;
  resume: () => Promise<void>;
  // Turn provenance (ADR 0042 § 4, turn-provenance.ts): the sources of the turn running now
  // (empty between turns), and whether any write sent is still waiting for a turn to take it.
  provenance: () => string[];
  unconsumed: () => boolean;
  // The writes the running turn is on and those queued behind it, for a manager's read (ADR 0046).
  inFlight: () => InFlight;
  // The operator interrupted the turn running now (ADR 0049: its end is no reply).
  interrupted: () => boolean;
}

export interface SupervisorOptions {
  record: SessionRecord;
  log: EventLog;
  sessions: SessionStore;
  git: GitService;
  spawn: (request: SpawnRequest) => AgentProcess;
  adapter: AgentAdapter;
  emit: (event: FluxEvent) => void;
  emitEphemeral: (message: Ephemeral) => void;
  // Context size (ADR 0042 § 20); absent in tests that do not exercise it.
  context?: ContextTracker;
  // Held writes and the nudge sequence (ADR 0042 § 20); with `context`, the session is nudged.
  held?: HeldStore;
  comments?: Pick<CommentStore, 'unmark'>;
  // The sequence's step and command limits, and how long after a turn's end a pending write may
  // still start its own turn (supervisor-turns.ts); the defaults unless a test shortens them.
  sequenceLimits?: SequenceLimits;
  settleMs?: number;
  // How long an interrupt sent before its turn opened waits for it (supervisor-interrupt.ts).
  interruptGraceMs?: number;
  // The box's settings, for the amber threshold the session meter reads against (its defaults
  // when absent), and the meter's clock (supervisor-meter.ts); a test sets both.
  settings?: { get: () => FluxSettings };
  now?: () => number;
  // The router (ADR 0042 § 5), told when the agent is closed; absent in tests that skip routing;
  // when a nudge sequence's step limit kills the running turn; and at every exit of the agent,
  // which a sequence that carries on past it logs nothing for.
  router?: {
    closed: (session: string) => void;
    limited: (session: string, since: number) => void;
    exited: (session: string, caused: boolean) => void;
  };
  // The managers' session waits (ADR 0046 § 1), told when the binder (supervisor-turns.ts) or a
  // close of an idle session lets go of writes still waiting for a turn, which logs nothing, so a
  // wait for the session's idle looks again; absent in tests that skip them.
  waits?: { settled: (session: string) => void };
}

// A types-only module still needs a runtime export named as the file for the module shape rule
// and for the coverage table; this is that export.
export const supervisorTypes = { version: 1 } as const;
