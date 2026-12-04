import type { ContextLevel } from '@flux/protocol';

import { contextLevel } from '../context-level.ts';
import type { SessionStore } from '../create-session-store.ts';

// § 20's drop rules (ADR 0042), for a session that was routed until now: its undelivered
// `context-high` entry was dropped, or it stopped being routed (a detach, an archive, a move to
// Unassigned, `routing: off`). `contextNotified` goes one level down, never below what the phone
// already heard (`contextPushed`), so the session's next reading at red pushes as an unrouted one
// does. The entry's level is the one `contextNotified` was raised to when it was made (coalescing
// keeps the newest), so "below the entry's level" and "one below its current value" are one rule.
// Nothing is pushed now. A `chain` manager keeps its columns (§ 12): the caller leaves it out.

const below: Record<ContextLevel, ContextLevel> = { red: 'high', high: 'ok', ok: 'ok' };

type Columns = Pick<SessionStore, 'context' | 'setContext'>;

const unrouted = (sessions: Columns, session: string): void => {
  const c = sessions.context(session);
  const notified = contextLevel.max(below[c.notified], c.pushed);
  if (notified !== c.notified) sessions.setContext(session, { ...c, notified });
};

// A waking `context-high` entry pushed now (`routing: off`) counts as told at its level.
const pushed = (sessions: Columns, session: string): void => {
  const c = sessions.context(session);
  const level = contextLevel.max(c.pushed, c.notified);
  if (level !== c.pushed) sessions.setContext(session, { ...c, pushed: level });
};

export const unrouteContext: { unrouted: typeof unrouted; pushed: typeof pushed } = {
  unrouted,
  pushed,
};
