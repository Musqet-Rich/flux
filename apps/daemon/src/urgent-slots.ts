// One push per session per `gapMs`, kept in memory only: an urgent push every 10 minutes (ADR 0060
// § 4), a plain one every 5 (ADR 0061 § 1.4). `take` takes the session's slot when it may ring
// now and returns what gives that slot back (a notify that failed to log, so never rang), or null
// when it had one; slots older than the gap are pruned at each take, so only the sessions that
// rang within the gap are held.

export type GiveBack = () => void;

export interface UrgentSlots {
  take: (session: string) => GiveBack | null;
  // How many sessions hold a slot now.
  held: () => number;
}

export const urgentSlots = (now: () => number, gapMs: number): UrgentSlots => {
  const rang = new Map<string, number>();
  return {
    take: (session) => {
      const at = now();
      for (const [key, when] of rang) if (at - when >= gapMs) rang.delete(key);
      if (rang.has(session)) return null;
      rang.set(session, at);
      return () => {
        if (rang.get(session) === at) rang.delete(session);
      };
    },
    held: () => rang.size,
  };
};
