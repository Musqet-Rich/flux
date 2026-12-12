import type { SessionSummary } from '@flux/protocol';

import type { ControlRequest } from './create-control-socket.ts';
import type { SessionStore } from './create-session-store.ts';

// `flux sessions` (ADR 0059's socket, read-only): every session's summary as the app's list has
// it, so a script can find the id to `flux send` to. Archived sessions only when asked for. Like
// `script.send` it names no caller: the socket's 0600 mode is the check, and the list holds no
// more than that user could read from the database.

type ScriptSessionsRequest = Extract<ControlRequest, { type: 'script.sessions' }>;

const list = (
  options: { sessions: Pick<SessionStore, 'list'> },
  request: ScriptSessionsRequest,
): { sessions: SessionSummary[] } => ({
  sessions: options.sessions
    .list()
    .filter((summary) => request.archived === true || summary.archived !== true),
});

export const scriptSessions: { list: typeof list } = { list };
