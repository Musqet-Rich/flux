import { guards } from '@flux/protocol';

import type { ControlRequest } from './create-control-socket.ts';
import type { SessionStore } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';
import type { ManagerRequest } from './manager/manager-types.ts';
import { textLines } from './manager/text-lines.ts';

// `flux_send` to a list or `children` (ADR 0063 §§ 2, 5.5): one manager message to several
// sessions in one call. The fan-out only picks the targets; each one is a whole `session.send`
// through the manager handler, so it meets the same authorisation, scope, refusals, `/clear`
// handling, context deferral and `manager.acted` audit as a single send. One target refused does
// not stop the others. With more than one target, each copy is labelled as a broadcast, so a Lead
// that gets one acts on it rather than relaying it as a fresh order of its own. The tool side is
// manager-send-tool.ts.

const { isRecord, isInteger, isArrayOf, isString } = guards;

type Broadcast = Extract<ControlRequest, { type: 'session.broadcast' }>;
type Send = Extract<ManagerRequest, { type: 'session.send' }>;

interface Outcome {
  target: string;
  outcome: 'sent' | 'held' | 'refused';
  seq?: number;
  contextTokens?: number;
  reason?: string;
  // A `/compact` kept for a busy session (ADR 0056), counted as held.
  queued?: true;
  // Builder reuse (ADR 0063 § 13): cleared first, or unarchived to take it.
  fresh?: true;
  revived?: true;
  // Who sent each held write the clear dropped (manager/reuse-gate.ts).
  dropped?: string[];
}

// Enough for a manager's own children several times over; a bigger fan-out is a mistake.
const cap = 20;

// The children are the live sessions under the caller: its direct children in the tree (`parent`,
// ADR 0042 § 1) and the sessions it opened (`opener`, § 9), as `flux_read` lists them
// (manager/fleet-scope.ts). Sorted by id: the list is by recency, whose ties would make the
// result's order vary from call to call.
const childrenOf = (sessions: SessionStore, caller: string): string[] =>
  sessions
    .list()
    .filter(
      (s) =>
        s.archived !== true && (s.parent === caller || sessions.get(s.session).opener === caller),
    )
    .map((s) => s.session)
    .toSorted((a, b) => a.localeCompare(b));

// ADR 0063 § 5.5's prefix. The sender is named as a wake line names a session, id then title, the
// title on one line so it cannot start a line of its own, and with no `"` to close the quote early.
const labelOf = (sessions: SessionStore, caller: string, count: number): string => {
  const title = textLines(sessions.get(caller).title)
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .join(' ')
    .replaceAll('"', "'");
  const sender = title === '' ? caller : `${caller} "${title}"`;
  return `Broadcast from ${sender} to ${String(count)} sessions: act on it, do not relay it.`;
};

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
  const reuse = {
    ...(record['fresh'] === true ? { fresh: true as const } : {}),
    ...(record['revived'] === true ? { revived: true as const } : {}),
    ...(isArrayOf(record['dropped'], isString) ? { dropped: record['dropped'] } : {}),
  };
  if (record['deferred'] !== 'context') return { target, outcome: 'sent', ...seq, ...reuse };
  const tokens = record['contextTokens'];
  return {
    target,
    outcome: 'held',
    ...seq,
    ...(isInteger(tokens) ? { contextTokens: tokens } : {}),
    ...reuse,
  };
};

const sendOne = async (
  send: (request: Send) => Promise<unknown>,
  request: Broadcast,
  target: string,
  label: string | undefined,
): Promise<Outcome> => {
  try {
    const result = await send({
      type: 'session.send',
      session: request.session,
      target,
      text: request.text,
      ...(request.fresh === true ? { fresh: true as const } : {}),
      ...(label === undefined ? {} : { label }),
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
  const targets = targetsOf(sessions, request);
  // One target is not a broadcast: it gets the text unchanged, as a single send would. A slash
  // command is run as written, so its copies never carry the label (manager/send-to-target.ts).
  // The count is the sessions it was addressed to, a refused one included.
  const label = targets.length > 1 ? labelOf(sessions, request.session, targets.length) : undefined;
  const results = await Promise.all(targets.map((target) => sendOne(send, request, target, label)));
  const count = (outcome: Outcome['outcome']): number =>
    results.filter((r) => r.outcome === outcome).length;
  return { results, sent: count('sent'), held: count('held'), refused: count('refused') };
};

// One value export per file (engineering.md § Code style).
export const managerBroadcast: { fan: typeof fan; cap: number } = { fan, cap };
