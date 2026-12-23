import type { Attachment } from './attachment.ts';
import { attachment } from './attachment.ts';
import { guards } from './guards.ts';
import { isCodeRef } from './is-code-ref.ts';
import type { RoutingPayloads } from './routing-payloads.ts';
import { routingPayloads } from './routing-payloads.ts';
import type { ChoicesPayload, PushPayload } from './operator-payloads.ts';
import { operatorPayloads } from './operator-payloads.ts';
import type { ReportPayload } from './report-payload.ts';
import { reportPayload } from './report-payload.ts';
import type { OpenPayload } from './tree-methods.ts';
import { treeMethods } from './tree-methods.ts';

// Payload shapes and guards for every event type (protocol.md § 5). One guard per type, looked up
// by the envelope guard in flux-event.ts. Adding an event means a type, a guard and a test here.

const {
  isString,
  isFilledString,
  isBoolean,
  isNumber,
  isInteger,
  isRecord,
  isArrayOf,
  isOneOf,
  isOptional,
} = guards;

const harnessKinds = ['claude', 'pi', 'opencode'] as const;
export type HarnessKind = (typeof harnessKinds)[number];

const sessionStates = ['idle', 'running', 'waiting_user', 'ended'] as const;
export type SessionState = (typeof sessionStates)[number];

// A session's context level (ADR 0042 § 20): `high` above `flux.contextHighTokens` (shown amber),
// `red` above `flux.contextRedTokens`. The values the box sends today; every wire field carrying
// one is a loose string, so a later value never fails a cached device's guard.
export type ContextLevel = 'ok' | 'high' | 'red';

export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface RateWindow {
  name: string;
  utilisation: number;
  resetsAt: string;
}

export interface LineRange {
  startLine: number;
  endLine: number;
}

export interface CodeRef {
  path: string;
  rev: string;
  range?: LineRange;
}

export interface ChangedFile {
  path: string;
  status: 'A' | 'M' | 'D' | 'R';
  from?: string;
}

// The routing audit events (`routed`, `wake`, `escalated`, ADR 0042 § 16): routing-payloads.ts.
// `open`, a session joining the tree (ADR 0063 § 1.4), is tree-methods.ts's; `report`, a managed
// session's `flux_report` (§ 4), is report-payload.ts's; `choices` and `push`, a top-level
// session's `flux_choices` and `flux_push` (§ 3), are operator-payloads.ts's.
export interface EventPayloads extends RoutingPayloads {
  open: OpenPayload;
  report: ReportPayload;
  choices: ChoicesPayload;
  push: PushPayload;
  'session.created': {
    repo: string;
    worktree: string;
    branch: string;
    base: string;
    harness: HarnessKind;
    agentSessionId?: string;
    title?: string;
  };
  'session.state': { state: SessionState; reason?: string };
  // `by` is the manager session that renamed it (`flux_update` with a `title`), absent for the operator.
  'session.renamed': { title: string; by?: string };
  // The session's Preview URL was set, or cleared with `null` (`sessions.setPreview`, ADR 0044);
  // `SessionSummary.previewUrl` follows.
  'session.preview': { url: string | null };
  // The worktree's HEAD moved, to another branch (an agent's `git switch`, say) or off any (a
  // detached HEAD, given as its short sha): the box checks when a turn ends, at a `vcs.changed`
  // notice and before the message that spawns an agent, and `SessionSummary.head` follows.
  'session.head': { head: string };
  // The agent's context was dropped (`sessions.clear`, or a bare `/clear` sent as a message);
  // what follows is a fresh conversation, and where a device's timeline opens.
  'session.cleared': Record<string, never>;
  'msg.user': {
    text: string;
    refs?: CodeRef[];
    commentIds?: string[];
    replyTo?: number;
    // Files the operator attached, stored on the box (`attach.end`); absent when there are none.
    attachments?: Attachment[];
    // Held, not yet delivered (ADR 0042 § 20): the session is saving its notes and compacting
    // first, and delivers the held writes after as one turn, or drops each with a
    // `write.dropped`. Absent on a message delivered as it arrived.
    deferred?: boolean;
    // The `seq` of a dropped write this one resends from its draft, so other devices clear the
    // same offer (ADR 0042 § 20).
    draftOf?: number;
    // Who sent it, as a `turn.started` provenance names a source: `operator`, `manager:<session>`,
    // `wake`, `pr`, `script`, `update` (a self-update's message to a child that resumes itself, ADR
    // 0048 § 6) or `self` (the box's own; before 2.0 the agent's `flux_compact` too). An open set;
    // absent on a row an older daemon logged, and on one the harness itself reported.
    from?: string;
  };
  'msg.assistant': { text: string };
  'tool.start': { toolId: string; name: string; input: unknown; summary: string };
  'tool.end': { toolId: string; ok: boolean; summary: string; output?: unknown };
  // A turn began (ADR 0042 § 4): the session went from `idle` or `ended` to `running`.
  // `provenance` is who the turn is for, the sources of the writes it takes: `operator`,
  // `manager:<session>`, `wake`, `pr`, `script`, `update` or `self` (an open set); empty for a turn
  // the agent started itself.
  // `writes` are the seqs of the `msg.user` rows the turn took as its own, when the box knows them.
  'turn.started': { provenance?: string[]; writes?: number[] };
  'turn.ended': {
    // What this turn cost, never a running total; absent when the box cannot tell. `totalCostUsd`
    // is the agent's own running total where it reports one (Claude Code's `total_cost_usd`); a
    // Claude `turn.ended` logged before that field existed holds the running total in `costUsd`.
    costUsd?: number;
    totalCostUsd?: number;
    durationMs?: number;
    numTurns?: number;
    stopReason?: string;
    usage?: TokenUsage;
    // The session's context size as the turn ended: the prompt size of its last main-agent model
    // call (`agent.context`), never `usage`, which sums the turn's calls. Absent when the box
    // has no reading (opencode, or no call yet since a `/clear`).
    contextTokens?: number;
    // The turn ended on an error the harness flagged (an API error, a usage limit); absent when it
    // did not. A wake carried by such a turn goes back to the inbox (ADR 0042 § 7).
    error?: boolean;
  };
  rate_limit: { windows: RateWindow[] };
  // What the agent reports it is running (ADR 0028): the model id as the harness names it on
  // its stream, and the effort when the box can learn it (for Claude Code, from its transcript).
  // Logged when either changes, so the latest row is the current spec; distinct from the
  // configured `model`/`effort` on `SessionSummary`, which are what the session was asked for.
  'agent.spec': { model: string; effort?: string };
  // `ask`, `ask.answered`, `notify` and `manager.answered` are flux_ask's, flux_notify's and
  // flux_session_answer's, gone since ADR 0063 § 2: only an older build logs them.
  ask: { askId: string; question: string; options?: string[]; timeoutAt: string };
  // `manager` is the manager session that answered through `flux_session_answer` (ADR 0042 § 9);
  // `by` stays `device` then, so a device that predates the field still reads a valid answer.
  'ask.answered': {
    askId: string;
    answer: string;
    by: 'device' | 'timeout' | 'aborted';
    manager?: string;
  };
  // `urgent` (ADR 0060 § 4) rides only on `blocked`: pushed even in quiet hours or a mute. A
  // reader that predates it sees a plain `blocked`. The box writes only `true`; `false` reads as
  // absent, so a stray boolean never turns a valid notify into an unknown event. `demoted` marks a
  // `blocked` the agent sent as urgent that the box took as a plain one, since its session already
  // had an urgent push in the last 10 minutes; the box writes only `true`. `push` (ADR 0061 § 1)
  // marks a notify on any level the agent asked to push, within its session's limit of one per 5
  // minutes; `notPushed` one past that limit, logged to the feed only. A demoted urgent is a push
  // request too. The box writes only `true` for each, never both.
  notify: {
    level: 'info' | 'done' | 'blocked';
    summary: string;
    urgent?: boolean;
    demoted?: boolean;
    push?: boolean;
    notPushed?: boolean;
  };
  // A file an agent offered the operator to download (`flux_file_send`, ADR 0036; no longer
  // emitted since ADR 0063 removed the tool): a copy taken at the call, stored with the
  // session's attachments and read back with `attach.read`; `note` is the agent's line about it,
  // when it gave one.
  'file.offered': { attachment: Attachment; note?: string };
  'files.changed': { files: ChangedFile[] };
  'comment.added': { commentId: string; ref: CodeRef; text: string };
  'comment.removed': { commentId: string };
  'comment.sent': { commentIds: string[]; msgSeq: number };
  // Agent signals (Claude Code system lines); `status` and `action` are open sets, the known
  // values are in protocol.md § 5. `agentType` is the Agent call's `subagent_type` when the box
  // saw the call; `tokens` is the subagent's own usage when the agent reports it. A
  // `task.progress` restates what the task is doing right now, for the agents strip.
  'task.started': {
    taskId: string;
    toolUseId: string;
    description: string;
    background: boolean;
    agentType?: string;
  };
  'task.progress': { taskId: string; description: string; tokens?: number };
  'task.ended': { taskId: string; status: string; summary: string; tokens?: number };
  'pr.published': {
    provider: string;
    url: string;
    repo: string;
    identifier: string;
    action: string;
  };
  'hook.failed': { hookName: string; hookEvent: string; exitCode?: number; stderr: string };
  // Claude Code compacted the conversation (architecture.md § Adapter). `trigger` is the reason
  // (`manual`, `auto`, … — open set), `preTokens`/`postTokens` the context size before and after,
  // `durationMs` how long it took, `result` the outcome read from the status line (`success`,
  // `failure`; open set). The device draws an indeterminate indicator while a compaction is in
  // flight and this marks it done with the token delta.
  'compact.boundary': {
    trigger: string;
    preTokens: number;
    postTokens: number;
    durationMs: number;
    result: string;
  };
  // A manager agent (ADR 0025) acted on another session: `actor` is the manager's own session,
  // `action` the verb it ran (`list` is read-only and not audited, so it is not a value here),
  // `target` the session it acted on, `detail` a one-line description. Appended to the target
  // session's log so the operator can always reconstruct what the manager did.
  'manager.acted': {
    actor: string;
    action: 'open' | 'send' | 'close' | 'read';
    target: string;
    detail: string;
  };
  // A manager answered an open `ask` of another session (`flux_session_answer`, ADR 0042 § 9):
  // `actor` is the manager's own session, `target` the session that asked, `askId` the ask it
  // settled, `detail` a one-line copy of the answer. A new type rather than a `manager.acted`
  // action, because that guard is a strict enum and a device that predates a new value would
  // reject the whole sync page; an unknown type renders as an opaque row instead (protocol.md § 8).
  'manager.answered': { actor: string; target: string; askId: string; detail: string };
  // A held write (`msg.user` with `deferred`, ADR 0042 § 20) that will never be delivered: `seq`
  // names it, `by` who sent it (`operator`, or `manager` with the manager session in `manager`;
  // open set), `reason` why (`interrupt`, `restart`, `clear`, `archive`, `daemon restarted`,
  // `delivery failed`, `closed`; open set). Also a manager's `/compact` that waited and never went
  // (its row is not `deferred`). A device offers the operator's back as a draft, and reverses its
  // `comment.sent`.
  'write.dropped': { seq: number; by: string; manager?: string; reason: string };
  // A pull request the session watches changed on GitHub (the daemon's PR poller, ADR 0045).
  // `repo` is `owner/name`; `change` is an open set (`merged`, `closed`, `checks_failed`,
  // `checks_passed`, `review`, `head`, `conflict` (ADR 0063 § 7) today); `headSha` the PR's
  // head when it was seen. Each review is told once, as its own `review` carrying its state,
  // author and time; a `checks_failed` carries the names of the checks that failed.
  'pr.changed': PrChanged;
  raw: { agent: string; data: unknown };
}

export interface PrChanged {
  repo: string;
  number: number;
  url: string;
  change: string;
  headSha: string;
  reviewState?: string;
  reviewer?: string;
  reviewedAt?: string;
  failedChecks?: string[];
}

export type EventType = keyof EventPayloads;

type PayloadGuards = { [T in EventType]: (value: unknown) => value is EventPayloads[T] };

const isStrings = (value: unknown): value is string[] => isArrayOf(value, isString);

const isTokenUsage = (v: unknown): v is TokenUsage =>
  isRecord(v) &&
  isInteger(v['input']) &&
  isInteger(v['output']) &&
  isInteger(v['cacheRead']) &&
  isInteger(v['cacheWrite']);

const isRateWindow = (v: unknown): v is RateWindow =>
  isRecord(v) &&
  isString(v['name']) &&
  isNumber(v['utilisation']) &&
  v['utilisation'] >= 0 &&
  v['utilisation'] <= 1 &&
  isString(v['resetsAt']);

const isChangedFile = (v: unknown): v is ChangedFile =>
  isRecord(v) &&
  isString(v['path']) &&
  isOneOf(v['status'], ['A', 'M', 'D', 'R']) &&
  isOptional(v['from'], isString);

export const eventPayloads: PayloadGuards = {
  ...routingPayloads,
  open: treeMethods.openEvent,
  report: reportPayload.is,
  choices: operatorPayloads.isChoices,
  push: operatorPayloads.isPush,
  'session.created': (v): v is EventPayloads['session.created'] =>
    isRecord(v) &&
    isString(v['repo']) &&
    isString(v['worktree']) &&
    isString(v['branch']) &&
    isString(v['base']) &&
    isOneOf(v['harness'], harnessKinds) &&
    isOptional(v['agentSessionId'], isString) &&
    isOptional(v['title'], isString),
  'session.state': (v): v is EventPayloads['session.state'] =>
    isRecord(v) && isOneOf(v['state'], sessionStates) && isOptional(v['reason'], isString),
  'session.renamed': (v): v is EventPayloads['session.renamed'] =>
    isRecord(v) && isString(v['title']) && isOptional(v['by'], isString),
  'session.preview': (v): v is EventPayloads['session.preview'] =>
    isRecord(v) && (v['url'] === null || isString(v['url'])),
  'session.head': (v): v is EventPayloads['session.head'] => isRecord(v) && isString(v['head']),
  'session.cleared': (v): v is EventPayloads['session.cleared'] => isRecord(v),
  'msg.user': (v): v is EventPayloads['msg.user'] =>
    isRecord(v) &&
    isString(v['text']) &&
    isOptional(v['refs'], (r): r is CodeRef[] => isArrayOf(r, isCodeRef)) &&
    isOptional(v['commentIds'], isStrings) &&
    isOptional(v['replyTo'], (n): n is number => isInteger(n, 1)) &&
    isOptional(v['attachments'], (a): a is Attachment[] => isArrayOf(a, attachment.is)) &&
    isOptional(v['deferred'], isBoolean) &&
    isOptional(v['draftOf'], (n): n is number => isInteger(n, 1)) &&
    isOptional(v['from'], isString),
  'msg.assistant': (v): v is EventPayloads['msg.assistant'] => isRecord(v) && isString(v['text']),
  'tool.start': (v): v is EventPayloads['tool.start'] =>
    isRecord(v) &&
    isString(v['toolId']) &&
    isString(v['name']) &&
    'input' in v &&
    isString(v['summary']),
  'tool.end': (v): v is EventPayloads['tool.end'] =>
    isRecord(v) && isString(v['toolId']) && isBoolean(v['ok']) && isString(v['summary']),
  'turn.started': (v): v is EventPayloads['turn.started'] =>
    isRecord(v) &&
    isOptional(v['provenance'], isStrings) &&
    isOptional(v['writes'], (w) => isArrayOf(w, isNumber)),
  'turn.ended': (v): v is EventPayloads['turn.ended'] =>
    isRecord(v) &&
    isOptional(v['costUsd'], isNumber) &&
    isOptional(v['totalCostUsd'], isNumber) &&
    isOptional(v['durationMs'], isInteger) &&
    isOptional(v['numTurns'], isInteger) &&
    isOptional(v['stopReason'], isString) &&
    isOptional(v['usage'], isTokenUsage) &&
    isOptional(v['contextTokens'], isInteger) &&
    isOptional(v['error'], isBoolean),
  rate_limit: (v): v is EventPayloads['rate_limit'] =>
    isRecord(v) && isArrayOf(v['windows'], isRateWindow),
  'agent.spec': (v): v is EventPayloads['agent.spec'] =>
    isRecord(v) && isFilledString(v['model']) && isOptional(v['effort'], isFilledString),
  ask: (v): v is EventPayloads['ask'] =>
    isRecord(v) &&
    isString(v['askId']) &&
    isString(v['question']) &&
    isOptional(v['options'], isStrings) &&
    isString(v['timeoutAt']),
  'ask.answered': (v): v is EventPayloads['ask.answered'] =>
    isRecord(v) &&
    isString(v['askId']) &&
    isString(v['answer']) &&
    isOneOf(v['by'], ['device', 'timeout', 'aborted']) &&
    isOptional(v['manager'], isString),
  notify: (v): v is EventPayloads['notify'] =>
    isRecord(v) &&
    isOneOf(v['level'], ['info', 'done', 'blocked']) &&
    isString(v['summary']) &&
    isOptional(v['urgent'], isBoolean) &&
    isOptional(v['demoted'], isBoolean) &&
    isOptional(v['push'], isBoolean) &&
    isOptional(v['notPushed'], isBoolean),
  'file.offered': (v): v is EventPayloads['file.offered'] =>
    isRecord(v) && attachment.is(v['attachment']) && isOptional(v['note'], isString),
  'files.changed': (v): v is EventPayloads['files.changed'] =>
    isRecord(v) && isArrayOf(v['files'], isChangedFile),
  'comment.added': (v): v is EventPayloads['comment.added'] =>
    isRecord(v) && isString(v['commentId']) && isCodeRef(v['ref']) && isString(v['text']),
  'comment.removed': (v): v is EventPayloads['comment.removed'] =>
    isRecord(v) && isString(v['commentId']),
  'comment.sent': (v): v is EventPayloads['comment.sent'] =>
    isRecord(v) && isStrings(v['commentIds']) && isInteger(v['msgSeq'], 1),
  'task.started': (v): v is EventPayloads['task.started'] =>
    isRecord(v) &&
    isString(v['taskId']) &&
    isString(v['toolUseId']) &&
    isString(v['description']) &&
    isBoolean(v['background']) &&
    isOptional(v['agentType'], isString),
  'task.progress': (v): v is EventPayloads['task.progress'] =>
    isRecord(v) &&
    isString(v['taskId']) &&
    isString(v['description']) &&
    isOptional(v['tokens'], isInteger),
  'task.ended': (v): v is EventPayloads['task.ended'] =>
    isRecord(v) &&
    isString(v['taskId']) &&
    isString(v['status']) &&
    isString(v['summary']) &&
    isOptional(v['tokens'], isInteger),
  'pr.published': (v): v is EventPayloads['pr.published'] =>
    isRecord(v) &&
    isString(v['provider']) &&
    isString(v['url']) &&
    isString(v['repo']) &&
    isString(v['identifier']) &&
    isString(v['action']),
  'hook.failed': (v): v is EventPayloads['hook.failed'] =>
    isRecord(v) &&
    isString(v['hookName']) &&
    isString(v['hookEvent']) &&
    isOptional(v['exitCode'], isInteger) &&
    isString(v['stderr']),
  'compact.boundary': (v): v is EventPayloads['compact.boundary'] =>
    isRecord(v) &&
    isString(v['trigger']) &&
    isInteger(v['preTokens']) &&
    isInteger(v['postTokens']) &&
    isInteger(v['durationMs']) &&
    isString(v['result']),
  'manager.acted': (v): v is EventPayloads['manager.acted'] =>
    isRecord(v) &&
    isString(v['actor']) &&
    isOneOf(v['action'], ['open', 'send', 'close', 'read']) &&
    isString(v['target']) &&
    isString(v['detail']),
  'manager.answered': (v): v is EventPayloads['manager.answered'] =>
    isRecord(v) &&
    isString(v['actor']) &&
    isString(v['target']) &&
    isString(v['askId']) &&
    isString(v['detail']),
  'write.dropped': (v): v is EventPayloads['write.dropped'] =>
    isRecord(v) &&
    isInteger(v['seq'], 1) &&
    isString(v['by']) &&
    isOptional(v['manager'], isString) &&
    isString(v['reason']),
  'pr.changed': (v): v is EventPayloads['pr.changed'] =>
    isRecord(v) &&
    isFilledString(v['repo']) &&
    isInteger(v['number'], 1) &&
    isString(v['url']) &&
    isFilledString(v['change']) &&
    isString(v['headSha']) &&
    isOptional(v['reviewState'], isString) &&
    isOptional(v['reviewer'], isString) &&
    isOptional(v['reviewedAt'], isString) &&
    isOptional(v['failedChecks'], isStrings),
  raw: (v): v is EventPayloads['raw'] => isRecord(v) && isString(v['agent']) && 'data' in v,
};
