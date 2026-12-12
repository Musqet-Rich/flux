// One push per session per `gapMs`, kept in memory only: an urgent push every 10 minutes (ADR 0060
// § 4), a plain one every 5 (ADR 0061 § 1.4). `take` takes the session's slot when it may ring
// now and returns what gives that slot back (a notify that failed to log, so never rang), or null
// when it had one; slots older than the gap are pruned at each take, so only the sessions that
// rang within the gap are held.

export type GiveBack = () => void;

export interface PushSlots {
  take: (session: string) => GiveBack | null;
  // Whether the session rang within the gap, taking nothing.
  holds: (session: string) => boolean;
  // The session rang now, by another path (a held push sent when quiet hours or a mute ended).
  stamp: (session: string) => void;
  // How many sessions hold a slot now.
  held: () => number;
}

export const pushSlots = (now: () => number, gapMs: number): PushSlots => {
  const rang = new Map<string, number>();
  const prune = (at: number): void => {
    for (const [key, when] of rang) if (at - when >= gapMs) rang.delete(key);
  };
  return {
    take: (session) => {
      const at = now();
      prune(at);
      if (rang.has(session)) return null;
      rang.set(session, at);
      return () => {
        if (rang.get(session) === at) rang.delete(session);
      };
    },
    holds: (session) => {
      prune(now());
      return rang.has(session);
    },
    stamp: (session) => {
      rang.set(session, now());
    },
    held: () => rang.size,
  };
};
