// One urgent push per session per 10 minutes (ADR 0060 § 4), kept in memory only. `take` is
// whether the session may ring urgent now, taking its slot when it may; slots older than the gap
// are pruned at each take, so only the sessions that rang in the last 10 minutes are held.

export interface UrgentSlots {
  take: (session: string) => boolean;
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
      if (rang.has(session)) return false;
      rang.set(session, at);
      return true;
    },
    held: () => rang.size,
  };
};
