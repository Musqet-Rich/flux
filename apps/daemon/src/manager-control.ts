import type { AgentSpec, FluxEvent, RpcMethods, SessionSummary } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { clipLine } from './clip-line.ts';
import type { AskRegistry } from './create-ask-registry.ts';
import type { ControlRequest } from './create-control-socket.ts';
import type { EventLog } from './create-event-log.ts';
import type { SessionRecord, SessionStore } from './create-session-store.ts';
import type { SessionSupervisor } from './create-session-supervisor.ts';
import { DaemonError } from './daemon-error.ts';
import { managerAsks } from './manager-asks.ts';
import { sessionLifecycle } from './session-lifecycle.ts';

// The manager surface (ADR 0025): a session marked `manager` may list / open / send / close / read
// OTHER sessions, and answer the open asks of sessions it opened (ADR 0042 § 9, manager-asks.ts).
// Every verb is authorised against the CALLER's persisted `manager` flag (§5), so a hand-crafted
// control frame from a non-manager is rejected even though the socket is local. The
// four mutating verbs are audited to the TARGET session's log as `manager.acted` (§4); `list` is
// read-only and not audited. Lifecycle is not duplicated here: open and close call the same ops the
// RPC session-handlers use. An answer is audited as `manager.answered`, by the ask's own handler
// once the answer is logged (create-control-handler.ts).

type OpenParams = RpcMethods['sessions.create']['params'];
type ManagerAction = 'open' | 'send' | 'close' | 'read';
type Audit = (target: string, action: ManagerAction, detail: string) => void;

export interface ManagerControlOptions {
  asks: AskRegistry;
  log: EventLog;
  sessions: SessionStore;
  supervisor: (record: SessionRecord) => SessionSupervisor;
  emit: (event: FluxEvent) => void;
  // The shared create op (create-session-handlers.ts), emitting `session.created` as it does on the
  // wire; returns the new session's summary. `opener` (the calling manager, ADR 0042 § 9) is written
  // with the row, so it is there even if the create fails after the insert.
  openSession: (params: OpenParams, opener: string) => Promise<SessionSummary>;
  // The shared archive op (session-lifecycle.ts): closes the agent and hides the session.
  archiveSession: (session: string) => Promise<void>;
  // The shared clear op (session-lifecycle.ts), for a `/clear` sent as text (ADR 0034).
  clearSession: (session: string) => Promise<{ seq: number }>;
  // The saved Agents, to refuse opening a manager (§6).
  getAgents: () => AgentSpec[];
  // The seq ranges of each session's nudge and compact turns (ADR 0042 § 20), skipped by a read
  // so it still shows the last real reply; absent in tests that do not exercise them.
  held?: { skips: (session: string) => [number, number][] };
}

export type ManagerRequest = Extract<
  ControlRequest,
  {
    type:
      | 'sessions.list'
      | 'session.open'
      | 'session.send'
      | 'session.close'
      | 'session.read'
      | 'session.answer';
  }
>;

const isManagerRequest = (request: ControlRequest): request is ManagerRequest =>
  request.type === 'sessions.list' ||
  request.type === 'session.open' ||
  request.type === 'session.send' ||
  request.type === 'session.close' ||
  request.type === 'session.read' ||
  request.type === 'session.answer';

const readCap = 40;

// The newest assistant message rides along with the digest, unclipped up to this many characters:
// it is usually the turn's report, the part a manager most needs, and the 120-character line
// clip below cuts it off.
const lastReplyCap = 20_000;

// A notify summary is often the child's report itself, so its digest line is not clipped to 120
// characters like the others: it is flattened to one line and kept whole up to this many characters.
const notifyCap = 4_000;

const notifyText = (summary: string): string => {
  const flat = summary.replaceAll('\n', ' ');
  return flat.length > notifyCap
    ? `${flat.slice(0, notifyCap)}… (${String(flat.length - notifyCap)} more characters)`
    : flat;
};

// The newest assistant message outside the nudge and compact turns (ADR 0042 § 20): the reply to
// a nudge is the agent's notes about itself, not its last real reply.
const lastReal = (
  log: EventLog,
  target: string,
  skipped: (seq: number) => boolean,
): FluxEvent | null => {
  const event = log.lastOfType(target, 'msg.assistant');
  if (event === null || !skipped(event.seq)) return event;
  let found: FluxEvent | null = null;
  let since = 0;
  for (;;) {
    const page = log.read(target, since);
    for (const e of page.events) if (e.type === 'msg.assistant' && !skipped(e.seq)) found = e;
    const last = page.events.at(-1);
    if (page.complete || last === undefined) return found;
    since = last.seq;
  }
};

const lastReply = (log: EventLog, target: string, skipped: (seq: number) => boolean): string => {
  const event = lastReal(log, target, skipped);
  if (event === null || !fluxEvent.isKnown(event) || event.type !== 'msg.assistant') return '';
  const text = event.payload.text;
  const body =
    text.length > lastReplyCap
      ? `${text.slice(0, lastReplyCap)}\n… (${String(text.length - lastReplyCap)} more characters)`
      : text;
  return `\n\nlast assistant message (seq ${String(event.seq)}, in full):\n${body}`;
};

// One line of a target's activity, roles and short text, for the read digest; null for events that
// do not belong in a supervision summary. If-chains, not a switch, keep the union narrowing without
// listing every event type the daemon knows.
const digestLine = (event: FluxEvent): string | null => {
  if (!fluxEvent.isKnown(event)) return null;
  if (event.type === 'msg.user') return `user: ${clipLine(event.payload.text)}`;
  if (event.type === 'msg.assistant') return `assistant: ${clipLine(event.payload.text)}`;
  if (event.type === 'tool.start' || event.type === 'tool.end') {
    return `tool: ${clipLine(event.payload.summary)}`;
  }
  if (event.type === 'notify')
    return `notify (${event.payload.level}): ${notifyText(event.payload.summary)}`;
  if (event.type === 'ask') return `ask: ${clipLine(event.payload.question)}`;
  if (event.type === 'ask.answered') return managerAsks.answeredLine(event);
  if (event.type === 'manager.answered') {
    const { actor, askId, detail } = event.payload;
    return `manager ${actor} answered ask ${askId}: ${detail}`;
  }
  if (event.type === 'file.offered') return `offered file: ${event.payload.attachment.name}`;
  if (event.type === 'write.dropped') {
    const { seq, by, manager, reason } = event.payload;
    const sender = manager === undefined ? by : `manager ${manager}`;
    return `dropped unsent: message ${seq} from ${sender} (${reason})`;
  }
  if (event.type === 'session.state') return `state: ${event.payload.state}`;
  return null;
};

const makeAudit =
  (options: ManagerControlOptions, actor: string): Audit =>
  (target, action, detail) => {
    options.emit(
      options.log.append(target, {
        type: 'manager.acted',
        payload: { actor, action, target, detail },
      }),
    );
  };

// A session's context size, level and last compaction (ADR 0042 § 20), each only when known, so
// a plain manager sees a session growing before anyone pushes about it.
const contextOf = (
  s: SessionSummary,
): Pick<SessionSummary, 'contextTokens' | 'contextLevel' | 'compactedAt'> => ({
  ...(s.contextTokens === undefined ? {} : { contextTokens: s.contextTokens }),
  ...(s.contextLevel === undefined ? {} : { contextLevel: s.contextLevel }),
  ...(s.compactedAt === undefined ? {} : { compactedAt: s.compactedAt }),
});

const contextLine = (s: SessionSummary): string => {
  const parts = [
    ...(s.contextTokens === undefined ? [] : [`${String(s.contextTokens)} tokens`]),
    ...(s.contextLevel === undefined ? [] : [`level ${s.contextLevel}`]),
    ...(s.compactedAt === undefined ? [] : [`last compacted ${s.compactedAt}`]),
  ];
  return parts.length === 0 ? '' : `context: ${parts.join(', ')}\n`;
};

// Each session's open asks (ADR 0042 § 9) and context (§ 20) ride along, so a manager sees who
// is waiting and who is growing.
const listFleet = (options: ManagerControlOptions): unknown => ({
  sessions: options.sessions.list().map((s) =>
    Object.assign(
      {
        session: s.session,
        title: s.title,
        harness: s.harness,
        state: s.state,
        repo: s.repo,
        branch: s.branch,
        asks: managerAsks.listed(options.asks, s.session),
      },
      contextOf(s),
    ),
  ),
});

// Authorise, then dispatch. `caller` is looked up by its session id (its FLUX_SESSION): a session
// the store does not know, or one whose persisted `manager` flag is not true, is refused (§5).
const handleManagerRequest = async (
  options: ManagerControlOptions,
  request: ManagerRequest,
): Promise<unknown> => {
  const caller = options.sessions.get(request.session);
  if (caller.manager !== true) {
    throw new DaemonError('bad_params', `session ${request.session} is not a manager`);
  }
  const audit = makeAudit(options, request.session);
  if (request.type === 'sessions.list') return listFleet(options);
  refuseInSequence(options, caller, request.type);
  if (request.type === 'session.open') return openTarget(options, request, audit);
  if (request.target === request.session) {
    throw new DaemonError('bad_params', 'a manager cannot target its own session');
  }
  const target = options.sessions.get(request.target);
  if (request.type === 'session.send') return sendToTarget(options, request, target, audit);
  if (request.type === 'session.close') return closeTarget(options, target, audit);
  if (request.type === 'session.answer') {
    return managerAsks.answer(options.asks, options.log, request, target);
  }
  return readTarget(options, request, target, audit);
};

// While the manager is itself saving its notes and compacting (ADR 0042 § 20), its send, open and
// close are refused, so it does nothing else in those turns.
const refuseInSequence = (
  options: ManagerControlOptions,
  caller: SessionRecord,
  type: ManagerRequest['type'],
): void => {
  if (type !== 'session.open' && type !== 'session.send' && type !== 'session.close') return;
  const refused = options.supervisor(caller).refusal('manager');
  if (refused !== null) throw new DaemonError('conflict', refused);
};

// Only the operator can drop the operator's words (ADR 0042 § 20): a manager's close or `/clear`
// of a session holding an operator write is refused.
const refuseOperatorHeld = (options: ManagerControlOptions, target: SessionRecord): void => {
  if (!options.supervisor(target).holdsOperator()) return;
  throw new DaemonError(
    'conflict',
    `operator_write_held: session ${target.session} is holding the operator's message while it compacts; only the operator can drop it`,
  );
};

// A manager cannot open another manager (§6): a named Agent flagged `manager` is refused before any
// worktree is made. An unknown name falls through to the create op, which rejects it as bad_params.
const openTarget = async (
  options: ManagerControlOptions,
  request: Extract<ManagerRequest, { type: 'session.open' }>,
  audit: Audit,
): Promise<unknown> => {
  if (request.agent !== undefined) {
    const named = options.getAgents().find((a) => a.name === request.agent);
    if (named?.manager === true) {
      throw new DaemonError('bad_params', 'a manager cannot open another manager');
    }
  }
  const params: OpenParams = {
    repo: request.repo,
    branch: request.branch,
    harness: request.harness,
    ...(request.agent === undefined ? {} : { agent: request.agent }),
    ...(request.model === undefined ? {} : { model: request.model }),
    ...(request.effort === undefined ? {} : { effort: request.effort }),
    ...(request.base === undefined ? {} : { base: request.base }),
    ...(request.title === undefined ? {} : { title: request.title }),
  };
  const summary = await options.openSession(params, request.session);
  audit(summary.session, 'open', `${summary.harness} on ${summary.branch}`);
  return { session: summary.session, title: summary.title };
};

const sendToTarget = async (
  options: ManagerControlOptions,
  request: Extract<ManagerRequest, { type: 'session.send' }>,
  target: SessionRecord,
  audit: Audit,
): Promise<unknown> => {
  const { text } = request;
  if (target.archived) throw new DaemonError('bad_params', `session ${target.session} is archived`);
  managerAsks.refuseSend(options.asks, request.session, target);
  // A bare `/clear` is the clear here as on `agent.send` (ADR 0034): handed to the worker it
  // would run the harness's own, leaving the box resuming the old context at the next spawn.
  if (sessionLifecycle.isClearCommand(text)) {
    refuseOperatorHeld(options, target);
    const { seq } = await options.clearSession(target.session);
    audit(target.session, 'send', clipLine(text));
    return { seq };
  }
  const supervisor = options.supervisor(target);
  const seq = await supervisor.send(text, [], [], null, [], { manager: request.session });
  audit(target.session, 'send', clipLine(text));
  // Held while the session saves its notes and compacts (ADR 0042 § 20): delivered after, and
  // the manager is told so, with the size that caused it.
  if (!supervisor.holds(seq)) return { seq };
  const { contextTokens } = options.sessions.get(target.session);
  return { seq, deferred: 'context', ...(contextTokens === undefined ? {} : { contextTokens }) };
};

const closeTarget = async (
  options: ManagerControlOptions,
  target: SessionRecord,
  audit: Audit,
): Promise<unknown> => {
  if (target.archived) {
    throw new DaemonError('bad_params', `session ${target.session} is already archived`);
  }
  refuseOperatorHeld(options, target);
  await options.archiveSession(target.session);
  audit(target.session, 'close', `archived ${target.title}`);
  return { archived: target.session };
};

const readTarget = (
  options: ManagerControlOptions,
  request: Extract<ManagerRequest, { type: 'session.read' }>,
  target: SessionRecord,
  audit: Audit,
): unknown => {
  const limit = request.limit ?? readCap;
  const last = options.log.lastSeq(target.session);
  const since = Math.max(0, last - limit);
  const skips = options.held?.skips(target.session) ?? [];
  const skipped = (seq: number): boolean => skips.some(([from, to]) => seq >= from && seq <= to);
  const events = options.log.read(target.session, since, limit).events;
  const lines = events
    .filter((e) => !skipped(e.seq))
    .map((e) => digestLine(e))
    .filter((line): line is string => line !== null);
  const digest =
    contextLine(target) +
    (lines.length === 0 ? '(no recent activity)' : lines.join('\n')) +
    lastReply(options.log, target.session, skipped) +
    managerAsks.readSection(options.asks, request.session, target);
  audit(target.session, 'read', `read ${lines.length} of the last ${events.length} events`);
  return { digest, count: lines.length, ...contextOf(target) };
};

// One value export per file (engineering.md § Code style): the guard and the handler as one object.
export const managerControl: {
  is: typeof isManagerRequest;
  handle: typeof handleManagerRequest;
  clip: typeof clipLine;
} = { is: isManagerRequest, handle: handleManagerRequest, clip: clipLine };
