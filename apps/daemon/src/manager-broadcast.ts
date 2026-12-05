import { guards } from '@flux/protocol';

import { chainTools } from './chain-floor/chain-tools.ts';
import type { ControlRequest } from './create-control-socket.ts';
import type { SessionStore } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';
import type { Control } from './mcp-control.ts';

// `flux_session_broadcast`: one manager message to several sessions in one call. The fan-out only
// picks the targets; each one is a whole `session.send` through the manager handler, so it meets
// the same authorisation, refusals, `/clear` handling, context deferral and `manager.acted` audit
// as a single send. One target refused does not stop the others. Both ends live here: the daemon
// side (`fan`) and the tool side (`call`), which flux-mcp.mjs bundles; only types cross between.

const { isString, isRecord, isInteger, isArrayOf, isOneOf } = guards;

type Broadcast = Extract<ControlRequest, { type: 'session.broadcast' }>;
type Send = Extract<ControlRequest, { type: 'session.send' }>;

interface Outcome {
  target: string;
  outcome: 'sent' | 'held' | 'refused';
  seq?: number;
  contextTokens?: number;
  reason?: string;
  // A `/compact` kept for a busy session (ADR 0056), counted as held.
  queued?: true;
}

// Enough for a manager's own children several times over; a bigger fan-out is a mistake.
const cap = 20;

// The children are the live sessions the caller opened. This reads `opener` (ADR 0042 § 9); it
// moves to ADR 0042's `parent` when that lands. Sorted by id: the list is by recency, whose ties
// would make the result's order vary from call to call.
const childrenOf = (sessions: SessionStore, caller: string): string[] =>
  sessions
    .list()
    .filter((s) => s.archived !== true && sessions.get(s.session).opener === caller)
    .map((s) => s.session)
    .toSorted((a, b) => a.localeCompare(b));

// Deduplicated, never the caller itself (a manager cannot target its own session), at most `cap`.
const targetsOf = (sessions: SessionStore, request: Broadcast): string[] => {
  const ids = 'children' in request ? childrenOf(sessions, request.session) : request.targets;
  const targets = [...new Set(ids)].filter((id) => id !== request.session);
  if (targets.length === 0) {
    const none =
      'children' in request
        ? 'none of the sessions you opened is still open (unarchived)'
        : 'give at least one session id other than your own';
    throw new DaemonError('bad_params', `nothing to broadcast to: ${none}`);
  }
  if (targets.length > cap) {
    throw new DaemonError(
      'bad_params',
      `too many targets: ${String(targets.length)}, at most ${String(cap)} per broadcast${'children' in request ? '; list up to that many in targets instead' : ''}`,
    );
  }
  return targets;
};

// A single send's result read back as an outcome: held when it was deferred behind a compaction,
// or was a `/compact` queued until the session is idle.
const outcomeOf = (target: string, result: unknown): Outcome => {
  const record = isRecord(result) ? result : {};
  if (record['queued'] === 'compact') return { target, outcome: 'held', queued: true };
  const seq = isInteger(record['seq']) ? { seq: record['seq'] } : {};
  if (record['deferred'] !== 'context') return { target, outcome: 'sent', ...seq };
  const tokens = record['contextTokens'];
  return {
    target,
    outcome: 'held',
    ...seq,
    ...(isInteger(tokens) ? { contextTokens: tokens } : {}),
  };
};

const sendOne = async (
  send: (request: Send) => Promise<unknown>,
  request: Broadcast,
  target: string,
): Promise<Outcome> => {
  try {
    const result = await send({
      type: 'session.send',
      session: request.session,
      target,
      text: request.text,
      // Each copy carries the broadcast's `report` (ADR 0042 § 6), so it applies per target.
      ...(request.report === undefined ? {} : { report: request.report }),
    });
    return outcomeOf(target, result);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { target, outcome: 'refused', reason };
  }
};

// The targets are distinct sessions, so their sends run side by side; the results keep their order.
const fan = async (
  sessions: SessionStore,
  request: Broadcast,
  send: (request: Send) => Promise<unknown>,
): Promise<unknown> => {
  const results = await Promise.all(
    targetsOf(sessions, request).map((target) => sendOne(send, request, target)),
  );
  const count = (outcome: Outcome['outcome']): number =>
    results.filter((r) => r.outcome === outcome).length;
  return { results, sent: count('sent'), held: count('held'), refused: count('refused') };
};

const filled = (v: unknown): v is string => isString(v) && v !== '';

// Exactly one of `targets` and `children: true`, checked here so a malformed call never leaves the
// tool; the daemon re-checks the frame.
const requestOf = (session: string, input: Record<string, unknown>): Broadcast => {
  const { text, targets, children } = input;
  const report = chainTools.reportOf(input);
  if (!filled(text)) throw new DaemonError('bad_params', 'text is required');
  const listed = targets !== undefined;
  if (listed === (children === true)) {
    throw new DaemonError(
      'bad_params',
      'give exactly one of targets (a list of session ids) or children: true',
    );
  }
  if (!listed) return { type: 'session.broadcast', session, text, children: true, ...report };
  if (!isArrayOf(targets, filled)) {
    throw new DaemonError('bad_params', 'targets must be a list of session ids');
  }
  return { type: 'session.broadcast', session, text, targets, ...report };
};

const isOutcome = (v: unknown): v is Outcome =>
  isRecord(v) && isString(v['target']) && isOneOf(v['outcome'], ['sent', 'held', 'refused']);

const line = (r: Outcome): string => {
  const seq = r.seq === undefined ? '?' : String(r.seq);
  if (r.outcome === 'sent') return `${r.target}: sent (seq ${seq})`;
  if (r.outcome === 'refused') return `${r.target}: refused: ${r.reason ?? 'unknown reason'}`;
  if (r.queued === true) return `${r.target}: queued: busy, its /compact runs once it is idle`;
  const tokens =
    r.contextTokens === undefined
      ? ''
      : `, its context is ${String(Math.round(r.contextTokens / 1000))}k tokens`;
  return `${r.target}: held (seq ${seq}): saving its notes and compacting first${tokens}; delivered when that is done, no need to resend`;
};

// One line per target, then the totals.
const render = (result: unknown): string => {
  const list = isRecord(result) && Array.isArray(result['results']) ? result['results'] : [];
  const rows = list.filter((r) => isOutcome(r));
  const total = (outcome: Outcome['outcome']): number =>
    rows.filter((r) => r.outcome === outcome).length;
  const noun = rows.length === 1 ? 'session' : 'sessions';
  const totals = `Broadcast to ${String(rows.length)} ${noun}: ${String(total('sent'))} sent, ${String(total('held'))} held, ${String(total('refused'))} refused.`;
  return [...rows.map((r) => line(r)), totals].join('\n');
};

const call = async (
  control: Control,
  session: string,
  input: Record<string, unknown>,
): Promise<string> => render(await control(requestOf(session, input)));

// One value export per file (engineering.md § Code style).
export const managerBroadcast: { fan: typeof fan; call: typeof call; cap: number } = {
  fan,
  call,
  cap,
};
