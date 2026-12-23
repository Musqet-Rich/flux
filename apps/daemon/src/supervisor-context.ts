import type { ChangedFile, FluxEvent, SessionState } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { AgentProcess } from './claude/spawn-claude.ts';
import type { ContextSequence } from './create-context-sequence.ts';
import type { EventInput, EventLog } from './create-event-log.ts';
import { supervisorInterrupt } from './supervisor-interrupt.ts';
import { supervisorManagerStep } from './supervisor-manager-step.ts';
import { supervisorMeter } from './supervisor-meter.ts';
import type { RunningSpec, SendFrom, SupervisorOptions } from './supervisor-types.ts';
import type { Provenance } from './turn-provenance.ts';
import { turnProvenance } from './turn-provenance.ts';

// A session supervisor's state and its smallest moves (create-session-supervisor.ts): logging,
// the reported state, where HEAD is, the context size stamped on a turn's end, and the session
// meter's (supervisor-meter.ts, handed on here to keep the supervisor within its import budget).

export interface Context extends SupervisorOptions {
  session: string;
  worktree: string;
  // Where HEAD was last found, checked against the worktree whenever the agent, or the operator
  // on the box between agents, may have moved it, so the device's label follows a `git switch`.
  head: string;
  // The check a message with no agent to go to is waiting on; shared, so two messages arriving
  // together are logged in the order they came.
  spawnCheck: Promise<void> | null;
  state: SessionState;
  agentSessionId: string | null;
  // The last `agent.spec` in the log, so a repeat from the agent (every `message_start` names
  // the model) is not a row, across daemon restarts too. Null until the agent first says.
  spec: RunningSpec | null;
  // The effort the next spawn asks for: the record's, updated as the operator chooses.
  effort: string | undefined;
  agent: AgentProcess | null;
  closing: boolean;
  // Counts closes, so a message that was being prepared (its refs read, its head check run)
  // when one came can tell, and is refused rather than spawning an agent behind it.
  closes: number;
  // Lines are handled strictly in order even though some handlers await git.
  queue: Promise<void>;
  // Who wrote each write still pending (supervisor-turns.ts), oldest first, with the text sent: sent
  // while a turn ran, each may join that turn or start one of its own, and a turn that starts with
  // no send behind it takes the oldest. One whose echo is read while a turn runs was folded into it. `id` is shared with the
  // provenance's record of the same write.
  queued: { from: SendFrom; text: string; id: number }[];
  // The turn running (or about to start) was started by a write, and whether a line has shown it
  // starting: a turn the session started itself is checked as it ends.
  fromSend: boolean;
  started: boolean;
  // The text of the write the turn took as its own while its echo is still to come, so that echo
  // is not taken for a pending write's that has the same text.
  ownEcho: string | null;
  // After a turn ends with writes pending: forgets them if no turn starts in time.
  settle: ReturnType<typeof setTimeout> | null;
  // The operator interrupted: the exit that follows is theirs, not a crash.
  interrupting: boolean;
  // An interrupt waiting for the turn it stops to open (supervisor-interrupt.ts).
  deferredStop: ReturnType<typeof setTimeout> | null;
  // A stop went before the turn opened, so it goes again when it does (supervisor-interrupt.ts).
  stopOnOpen: boolean;
  // Claude's: the unread write a held stop waits to see echoed (supervisor-interrupt.ts).
  heldFor: string | null;
  // The text of the latest write that started a turn, if Claude will echo it; null otherwise.
  echoable: string | null;
  // The writes sent since a stop began waiting for an echo, any of whose echoes releases it.
  sentSince: string[];
  // The main agent's reply as streamed so far, empty once it is logged (`keepStreamed`).
  streamed: string;
  // What the last exit logged of a reply cut short, for a late line that says it whole (`unsaid`).
  cut: string;
  // Who the running turn is for, and the writes no turn has taken yet (turn-provenance.ts).
  provenance: Provenance;
  sequence: ContextSequence | null;
}

const changedFile = (file: { path: string; status: string; from?: string }): ChangedFile => {
  const status = file.status === '?' ? 'A' : file.status;
  return {
    path: file.path,
    status: status === 'A' || status === 'D' || status === 'R' ? status : 'M',
    ...(file.from === undefined ? {} : { from: file.from }),
  };
};

// A spec with no effort says the effort is unknown, not that there is none: a fresh process
// restating the model before its transcript has a line does not unsay the effort on record.
const restates = (next: RunningSpec, last: RunningSpec | null): boolean =>
  last !== null &&
  next.model === last.model &&
  (next.effort === undefined || next.effort === last.effort);

const lastSpec = (log: EventLog, session: string): RunningSpec | null => {
  const event = log.lastOfType(session, 'agent.spec');
  return event !== null && fluxEvent.isKnown(event) && event.type === 'agent.spec'
    ? event.payload
    : null;
};

const log = (ctx: Context, input: EventInput): FluxEvent => {
  const event = ctx.log.append(ctx.session, input);
  ctx.emit(event);
  return event;
};

// A reply the agent will never say whole (its process exited, its model call failed, its turn
// ended) is logged as far as it streamed, so text the operator was reading stays.
const keepStreamed = (ctx: Context): string => {
  const text = ctx.streamed;
  ctx.streamed = '';
  if (text.trim() === '') return '';
  log(ctx, { type: 'msg.assistant', payload: { text } });
  return text;
};

// A reply logged whole is what was streamed, or, from pi, the first of the blocks that were. Any
// other (an API error Claude words as a reply) comes after a reply cut short.
const saidWhole = (ctx: Context, whole: string): void => {
  const streamed = ctx.streamed.trim();
  const said = whole.trim();
  if (said.startsWith(streamed)) ctx.streamed = '';
  else if (streamed.startsWith(said)) ctx.streamed = streamed.slice(said.length);
  else keepStreamed(ctx);
};

const append = (ctx: Context, input: EventInput): FluxEvent => {
  if (input.type === 'msg.assistant' && input.parent === undefined) {
    saidWhole(ctx, input.payload.text);
  }
  if (input.type === 'turn.ended' && input.parent === undefined) keepStreamed(ctx);
  return log(ctx, input);
};

// A line read after its process's exit was handled (architecture.md § Harness traps) may say whole
// the reply that exit logged cut short: only what is not logged yet is, null when nothing is.
const unsaid = (ctx: Context, event: EventInput): EventInput | null => {
  if (event.type !== 'msg.assistant' || event.parent !== undefined || ctx.cut === '') return event;
  const cut = ctx.cut.trim();
  const said = event.payload.text.trim();
  // One of the blocks pi streamed, logged with the others.
  if (cut.startsWith(said)) {
    ctx.cut = cut.slice(said.length);
    return null;
  }
  if (!said.startsWith(cut)) return event;
  ctx.cut = '';
  return { ...event, payload: { ...event.payload, text: said.slice(cut.length) } };
};

// `writes`: the seqs of the writes the turn took as its own, so the router counts each once.
const turnStarted = (ctx: Context, provenance: string[]): void => {
  const writes = [...turnProvenance.own(ctx)];
  const payload = writes.length === 0 ? { provenance } : { provenance, writes };
  append(ctx, { type: 'turn.started', payload });
};

// `idle` or `ended` to `running` is a turn edge: the turn's provenance follows its state row
// (ADR 0042 § 4). `waiting_user` to `running` carries on the same turn.
const setState = (ctx: Context, next: SessionState, reason?: string): void => {
  const was = ctx.state;
  if (was === next) return;
  ctx.state = next;
  ctx.sessions.setState(ctx.session, next);
  const payload = { state: next, ...(reason === undefined ? {} : { reason }) };
  append(ctx, { type: 'session.state', payload });
  if (next !== 'running' || was === 'waiting_user') return;
  const provenance = turnProvenance.edge(ctx);
  if (provenance !== null) turnStarted(ctx, provenance);
};

// A worktree git cannot read (gone from disk) leaves the record as it was.
const checkHead = async (ctx: Context): Promise<void> => {
  const head = await ctx.git.head(ctx.worktree).catch(() => null);
  if (head === null || head === ctx.head) return;
  ctx.head = head;
  ctx.sessions.setHead(ctx.session, head);
  append(ctx, { type: 'session.head', payload: { head } });
};

// The main agent's `turn.ended` carries the session's context size as the turn ended, never the
// turn's summed usage (ADR 0042 § 20); asking for it also sends open devices the size.
const stamped = (ctx: Context, event: EventInput): EventInput => {
  if (event.type !== 'turn.ended' || event.parent !== undefined || ctx.context === undefined) {
    return event;
  }
  const contextTokens = ctx.context.turnEnded(ctx.session);
  return contextTokens === undefined
    ? event
    : { ...event, payload: { ...event.payload, contextTokens } };
};

export const supervisorContext: {
  changedFile: typeof changedFile;
  restates: typeof restates;
  lastSpec: typeof lastSpec;
  append: typeof append;
  keepStreamed: typeof keepStreamed;
  unsaid: typeof unsaid;
  setState: typeof setState;
  checkHead: typeof checkHead;
  stamped: typeof stamped;
  turnStarted: typeof turnStarted;
  // Turn provenance (turn-provenance.ts), reached through here by the supervisor.
  provenance: typeof turnProvenance;
  meter: typeof supervisorMeter;
  managerStep: typeof supervisorManagerStep;
  interrupt: typeof supervisorInterrupt;
} = {
  changedFile,
  restates,
  lastSpec,
  append,
  keepStreamed,
  unsaid,
  setState,
  checkHead,
  stamped,
  turnStarted,
  provenance: turnProvenance,
  meter: supervisorMeter,
  managerStep: supervisorManagerStep,
  interrupt: supervisorInterrupt,
};
