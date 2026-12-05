import { guards } from '@flux/protocol';

import { controlLost } from './control-lost.ts';
import { DaemonError } from './daemon-error.ts';
import type { Control } from './mcp-control.ts';
import type { Asked } from './wait-again.ts';
import { waitAgain } from './wait-again.ts';

// The `flux_session_wait` manager tool (ADR 0046 § 1); the daemon does the waiting
// (manager/wait-target.ts). The call's signal goes to the control connection, so an MCP cancel
// drops it and the daemon-side wait ends with it, as flux_pr_wait's does (mcp-control.ts). A daemon
// restart under it is carried across (wait-again.ts): the wait is made again with the time it has
// left and `since`, its first start, so a done or blocked report logged after that still counts.

const { isNumber, isOneOf, isRecord, isString } = guards;

const untils = ['idle', 'question', 'done', 'blocked'] as const;
// The daemon's default (manager/wait-target.ts), the budget for carrying it across a restart.
const defaultMs = 10 * 60_000;

const tool = {
  name: 'flux_session_wait',
  description:
    "Wait, without polling, until ANOTHER session reaches a point you can act on, instead of calling flux_session_read on a sleep timer. `until` is one of: `idle` (its turn has ended and no write to it is held or queued; a message you just sent with flux_session_send counts as pending, so call this straight after a send to wait for that turn), `question` (it has an open question), `done` or `blocked` (it reports that after the wait began). It returns early when what you wait for cannot happen until someone acts: the session goes idle (for question, done and blocked), it asks a question (for anything but question), it reports the other of done and blocked, or it ends or is archived; a session already idle with nothing pending returns at once. `timeoutMinutes` is 1 to 25, 10 by default. The result says whether the wait was met, ended early (and why) or timed out, then the session's state, any writes it has not yet run, any question it is waiting on and its last report, so you need no read to act on it. Your turn is blocked while it waits; it costs nothing meanwhile. Same reach as flux_session_read.",
  inputSchema: {
    type: 'object',
    properties: {
      target: { type: 'string', description: "The other session's id." },
      until: { type: 'string', enum: [...untils] },
      timeoutMinutes: {
        type: 'number',
        minimum: 1,
        maximum: 25,
        description:
          "How long to wait at most, in minutes (default 10, at most 25, below the agent's MCP client's 30-minute idle cut-off).",
      },
    },
    required: ['target', 'until'],
  },
};

// Below Claude Code's 30-minute MCP idle cut-off (friction 16), as flux_pr_wait's blocking cap.
const maxMinutes = 25;

const bad =
  'flux_session_wait wants: target a session id; until idle, question, done or blocked; timeoutMinutes a number from 1 to 25';

const request = (session: string, input: Record<string, unknown>): Record<string, unknown> => {
  const { target, until, timeoutMinutes: minutes } = input;
  const timed =
    minutes === undefined || (isNumber(minutes) && minutes >= 1 && minutes <= maxMinutes);
  if (!isString(target) || target === '' || !isOneOf(until, untils) || !timed) {
    throw new DaemonError('bad_params', bad);
  }
  const timeout = minutes === undefined ? {} : { timeoutMs: Math.round(minutes * 60_000) };
  return { type: 'session.wait', session, target, until, ...timeout };
};

const call = async (
  control: Control,
  session: string,
  input: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<string> => {
  const first = request(session, input);
  const again = (asked: Asked) => ({ ...first, ...asked });
  const budget = isNumber(first['timeoutMs']) ? first['timeoutMs'] : defaultMs;
  const answered = await waitAgain.run(control, { first, again }, budget, signal);
  if (answered === null) return controlLost.interrupted('flux_session_wait');
  const result = answered.result;
  return isRecord(result) && isString(result['text']) ? result['text'] : '(no answer)';
};

export const managerWaitTool: { tool: typeof tool; call: typeof call } = { tool, call };
