import type { EventPayloads, SessionState } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { ControlRequest } from './create-control-socket.ts';
import type { ManagerControlOptions } from './manager/manager-types.ts';
import type { WaitOutcome } from './manager/wait-met.ts';
import { waitTarget } from './manager/wait-target.ts';

// `flux send --wait` (ADR 0059's `flux send`, waited on): blocks until the target is idle with
// nothing pending, ends or is archived, through the daemon's session wait (ADR 0046 § 1,
// manager/wait-target.ts, `until: 'idle'`), so it costs nothing while it waits and ends when the
// CLI hangs up. Then it reads what the turns after the send logged (`after`, the send's seq): the
// last reply, the last report, and whether a turn ended on an error. It changes nothing, so a
// script may simply run it again. Like `script.send` it names no caller: the socket's 0600 mode
// is the check, and it reads no more than that user could read from the database.

type ScriptWaitRequest = Extract<ControlRequest, { type: 'script.wait' }>;

export interface ScriptWaitAnswer {
  outcome: WaitOutcome;
  state: SessionState;
  // The last reply after the send; null when there was none.
  reply: string | null;
  // The last report after the send: a `flux_report`, its kind as the level (a question is
  // `blocked`, progress `info`) and its status as the summary, or an older build's notify.
  report: { level: 'info' | 'done' | 'blocked'; summary: string } | null;
  // A turn after the send ended on an error the harness flagged (an API error, a usage limit).
  error: boolean;
  // The send was dropped while held, or never taken (no turn ended after it).
  dropped: boolean;
}

// A report's kind is a closed set where it enters the box, but a stored one is read as a string.
const levelOf = (kind: string): 'info' | 'done' | 'blocked' => {
  if (kind === 'done') return 'done';
  return kind === 'blocked' || kind === 'question' ? 'blocked' : 'info';
};

const reportOf = (p: EventPayloads['report']): NonNullable<ScriptWaitAnswer['report']> => ({
  level: levelOf(p.kind),
  summary: p.status,
});

type Seen = Pick<ScriptWaitAnswer, 'reply' | 'report' | 'error' | 'dropped'>;

// The turns a nudge sequence runs to save notes and compact (create-held-store.ts) are skipped,
// as `flux_read` skips them, so their replies and errors are not the script's.
const read = (
  options: ManagerControlOptions,
  session: string,
  after: number,
): Seen & { ended: boolean } => {
  const skips = options.held?.skips(session) ?? [];
  const skipped = (seq: number): boolean => skips.some(([from, to]) => seq >= from && seq <= to);
  const seen: Seen = { reply: null, report: null, error: false, dropped: false };
  let ended = false;
  for (const event of options.log.typedSince(session, after, [
    'msg.assistant',
    'report',
    'notify',
    'turn.ended',
    'write.dropped',
  ])) {
    if (!fluxEvent.isKnown(event)) continue;
    // A drop is logged before a restart's or archive's skip range is recorded over it, so it is
    // read whether skipped or not, as read-turn.ts reads drops.
    if (event.type === 'write.dropped' && event.payload.seq === after) seen.dropped = true;
    if (skipped(event.seq)) continue;
    if (event.type === 'msg.assistant' && event.payload.text.trim() !== '') {
      seen.reply = event.payload.text;
    }
    if (event.type === 'notify') seen.report = event.payload;
    if (event.type === 'report') seen.report = reportOf(event.payload);
    if (event.type === 'turn.ended') {
      ended = true;
      if (event.payload.error === true) seen.error = true;
    }
  }
  return { ...seen, ended };
};

const wait = async (
  options: ManagerControlOptions,
  request: ScriptWaitRequest,
  signal?: AbortSignal,
): Promise<ScriptWaitAnswer> => {
  const target = options.sessions.get(request.target);
  const { outcome } = await waitTarget(
    options,
    {
      until: 'idle',
      ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
    },
    target,
    signal,
  );
  const { state } = options.sessions.get(target.session);
  const { ended, ...seen } = read(options, target.session, request.after);
  // Idle with nothing pending, yet no turn ended after the send: it never ran. A write the box's
  // settle window takes as folded into a running turn (supervisor-turns.ts) counts as answered by
  // that turn, as the box itself counts it.
  const dropped = seen.dropped || (outcome === 'met' && !ended);
  return { outcome, state, ...seen, dropped };
};

export const scriptWait: { wait: typeof wait } = { wait };
