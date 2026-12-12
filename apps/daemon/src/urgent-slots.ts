// One urgent push per session per 10 minutes (ADR 0060 § 4), kept in memory only. `take` takes
// the session's slot when it may ring urgent now and returns what gives that slot back (a notify
// that failed to log, so never rang), or null when it had one; slots older than the gap are pruned
// at each take, so only the sessions that rang in the last 10 minutes are held.

export type GiveBack = () => void;

export interface UrgentSlots {
  take: (session: string) => GiveBack | null;
  // How many sessions hold a slot now.
  held: () => number;
}

const urgentGapMs = 10 * 60_000;

export const urgentSlots = (now: () => number): UrgentSlots => {
  const rang = new Map<string, number>();
  return {
    take: (session) => {
      const at = now();
      for (const [key, when] of rang) if (at - when >= urgentGapMs) rang.delete(key);
      if (rang.has(session)) return null;
      rang.set(session, at);
      return () => {
        if (rang.get(session) === at) rang.delete(session);
      };
    },
    held: () => rang.size,
  };
};
