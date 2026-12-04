import { guards } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import { managerEvents } from './manager-events.ts';
import type { Control } from './mcp-control.ts';

// The `flux_events_read` manager tool (manager-events.ts does the reading and rendering on the
// box). Its arguments are checked here with the socket's own guard, so a bad one gets a message
// that says what is wanted rather than the socket's bare `bad request`.

const { isInteger, isRecord, isString } = guards;

const tool = {
  name: 'flux_events_read',
  description:
    "Read logged events with their payloads in full: `notify` (a session's flux_notify, its summary whole, never clipped), `reply` (an assistant message, up to 20,000 characters each) and `state` (a session's state change and its reason). Across every session, or one with `session`. Returns the newest `limit` matching (default 50, max 200), oldest first, each as a header line (time, session id and title, seq, kind) then the text. `level` keeps only notify events at that level and, without `kinds`, means notify events alone. `since` (an ISO timestamp) keeps events strictly after it. Read-only: it changes nothing and is not audited.",
  inputSchema: {
    type: 'object',
    properties: {
      session: { type: 'string', description: "One session's id; omit for every session." },
      kinds: {
        type: 'array',
        items: { type: 'string', enum: ['notify', 'reply', 'state'] },
        description: 'Which kinds to read (default all three).',
      },
      level: { type: 'string', enum: ['info', 'done', 'blocked'] },
      since: { type: 'string', description: 'ISO timestamp; only events after it.' },
      limit: { type: 'number', description: 'How many of the newest to return (default 50).' },
    },
  },
};

const bad =
  'flux_events_read wants: session a session id; kinds a non-empty list of notify, reply, state; level info, done or blocked; since an ISO timestamp such as 2026-12-04T09:00:00Z; limit a whole number from 1';

// Only the arguments given are forwarded; a limit past the cap is lowered to it.
const request = (session: string, input: Record<string, unknown>): Record<string, unknown> => {
  const { limit } = input;
  const out: Record<string, unknown> = {
    type: 'events.read',
    session,
    ...(input['session'] === undefined ? {} : { target: input['session'] }),
    ...(input['kinds'] === undefined ? {} : { kinds: input['kinds'] }),
    ...(input['level'] === undefined ? {} : { level: input['level'] }),
    ...(input['since'] === undefined ? {} : { since: input['since'] }),
    ...(limit === undefined
      ? {}
      : { limit: isInteger(limit, 1) ? Math.min(limit, managerEvents.maxLimit) : limit }),
  };
  if (!managerEvents.is(out)) throw new DaemonError('bad_params', bad);
  return out;
};

const call = async (
  control: Control,
  session: string,
  input: Record<string, unknown>,
): Promise<string> => {
  const result = await control(request(session, input));
  return isRecord(result) && isString(result['text']) ? result['text'] : '(no events)';
};

// One value export per file (engineering.md § Code style).
export const managerEventsTool: { tool: typeof tool; call: typeof call } = { tool, call };
