import type { SessionState } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { ControlRequest } from './create-control-socket.ts';
import type { ManagerControlOptions } from './manager/manager-types.ts';
import type { WaitOutcome } from './manager/render-wait.ts';
import { waitTarget } from './manager/wait-target.ts';

// `flux send --wait` (ADR 0059's `flux send`, waited on): blocks until the target is idle with
// nothing pending, asks, ends or is archived, through the managers' own wait (ADR 0046 § 1,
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
  // The last `flux_notify` after the send.
  report: { level: 'info' | 'done' | 'blocked'; summary: string } | null;
  // Open questions, an ask's or an escalated one's.
  asks: string[];
  // A turn after the send ended on an error the harness flagged (an API error, a usage limit).
  error: boolean;
}

const read = (
  options: ManagerControlOptions,
  session: string,
  after: number,
): Pick<ScriptWaitAnswer, 'reply' | 'report' | 'error'> => {
  const seen: Pick<ScriptWaitAnswer, 'reply' | 'report' | 'error'> = {
    reply: null,
    report: null,
    error: false,
  };
  for (const event of options.log.typedSince(session, after, [
    'msg.assistant',
    'notify',
    'turn.ended',
  ])) {
    if (!fluxEvent.isKnown(event)) continue;
    if (event.type === 'msg.assistant' && event.payload.text.trim() !== '') {
      seen.reply = event.payload.text;
    }
    if (event.type === 'notify') seen.report = event.payload;
    if (event.type === 'turn.ended' && event.payload.error === true) seen.error = true;
  }
  return seen;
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
      type: 'session.wait',
      session: target.session,
      target: target.session,
      until: 'idle',
      ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
    },
    target,
    signal,
  );
  const { state } = options.sessions.get(target.session);
  const asks = options.asks.openFor(target.session).map((ask) => ask.question);
  return { outcome, state, asks, ...read(options, target.session, request.after) };
};

export const scriptWait: { wait: typeof wait } = { wait };
