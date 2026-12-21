import type { SessionStore } from '../create-session-store.ts';

// Whether a session is managed (ADR 0063 § 1.5) and so reports with flux_report (§ 4): it has a
// parent that is not archived. A parent that is down is still its manager and comes back; an
// archived one cannot be woken, so its orphans (routing/override.ts) are top-level until
// re-parented, as operator-prompt.ts already treats them. A parent the store no longer has counts
// as none.
export const hasManager = (sessions: Pick<SessionStore, 'get'>, session: string): boolean => {
  const { parent } = sessions.get(session);
  if (parent === undefined) return false;
  try {
    return !sessions.get(parent).archived;
  } catch {
    return false;
  }
};
