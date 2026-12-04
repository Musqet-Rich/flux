import type { SessionSummary } from '@flux/protocol';
import { reactive, watch } from 'vue';

// The last seq the operator saw each session at, for unread counts: kept current while the
// session is open, frozen once it is not, so the difference is what arrived behind their back.
// A session first seen (hello, a reconnect) counts as read: there is nothing to catch up on until
// a new event lands. Lives as long as the component that calls it, so a host that hides the tree
// (a closed drawer) keeps it mounted rather than recreating it.
export const useSeenSeqs = (
  sessions: () => readonly SessionSummary[],
  active: () => string | null,
): ((session: string) => number | undefined) => {
  const seen = reactive(new Map<string, number>());
  watch(
    () => ({ open: active(), seqs: sessions().map((s) => [s.session, s.lastSeq] as const) }),
    ({ open, seqs }) => {
      for (const [session, lastSeq] of seqs) {
        if (session === open || !seen.has(session)) seen.set(session, lastSeq);
      }
      // A session no longer listed (deleted, or the daemon switched) is forgotten.
      const live = new Set(seqs.map(([session]) => session));
      for (const session of seen.keys()) if (!live.has(session)) seen.delete(session);
    },
    { immediate: true },
  );
  return (session) => seen.get(session);
};
