import type { SessionSummary } from '@flux/protocol';
import { reactive, watch } from 'vue';

// The last seq the operator saw each session at, for unread counts: kept current while the
// session is open, frozen once it is not, so the difference is what arrived behind their back.
// A session first seen (hello, a reconnect) counts as read: there is nothing to catch up on until
// a new event lands. Kept per daemon, so a switch away and back finds them where they were:
// leaving blanks the list with no daemon open, which touches nothing, and a session no longer in
// its own daemon's list is forgotten. Lives as long as the component that calls it, so a host that
// hides the tree (a closed drawer) keeps it mounted rather than recreating it.
export const useSeenSeqs = (
  sessions: () => readonly SessionSummary[],
  active: () => string | null,
  daemon: () => string | null,
): ((session: string) => number | undefined) => {
  const byDaemon = reactive(new Map<string, Map<string, number>>());
  const mapOf = (id: string): Map<string, number> => {
    const known = byDaemon.get(id);
    if (known !== undefined) return known;
    const fresh = new Map<string, number>();
    byDaemon.set(id, fresh);
    // The reactive copy, so later writes are tracked.
    return byDaemon.get(id) ?? fresh;
  };
  watch(
    () => ({
      id: daemon(),
      open: active(),
      seqs: sessions().map((s) => [s.session, s.lastSeq] as const),
    }),
    ({ id, open, seqs }) => {
      if (id === null) return;
      const seen = mapOf(id);
      for (const [session, lastSeq] of seqs) {
        if (session === open || !seen.has(session)) seen.set(session, lastSeq);
      }
      const live = new Set(seqs.map(([session]) => session));
      for (const session of seen.keys()) if (!live.has(session)) seen.delete(session);
    },
    { immediate: true },
  );
  return (session) => {
    const id = daemon();
    return id === null ? undefined : byDaemon.get(id)?.get(session);
  };
};
