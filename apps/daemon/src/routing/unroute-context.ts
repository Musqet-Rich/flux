import type { ContextLevel } from '@flux/protocol';

import type { SessionStore } from '../create-session-store.ts';

// § 20's drop rules (ADR 0042), for a session that was routed until now: its undelivered
// `context-high` entry was dropped, or it stopped being routed (a detach, an archive, a move to
// Unassigned, `routing: off`). `contextNotified` goes one level down, so a later rise is routed
// again once the session is. The entry's level is the one `contextNotified` was raised to when it was made (coalescing
// keeps the newest), so "below the entry's level" and "one below its current value" are one rule.
// Nothing is pushed. A `chain` manager keeps its columns (§ 12): the caller leaves it out.

const below: Record<ContextLevel, ContextLevel> = { red: 'high', high: 'ok', ok: 'ok' };

type Columns = Pick<SessionStore, 'context' | 'setContext'>;

const unrouted = (sessions: Columns, session: string): void => {
  const c = sessions.context(session);
  const notified = below[c.notified];
  if (notified !== c.notified) sessions.setContext(session, { ...c, notified });
};

export const unrouteContext: { unrouted: typeof unrouted } = { unrouted };
