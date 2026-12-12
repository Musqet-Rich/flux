// Which sessions the operator is looking at (ADR 0049): each device connection reports the
// session it shows, or none when it shows none or is hidden (`presence.set`). The box keeps one
// value per connection, drops it when the connection goes, and lets it lapse 90 seconds after it
// was last sent, since the relay never says when a tab is gone (create-device-channels.ts); a
// shown session is sent again every 30 seconds. The notifier sends no reply-as-status push for a
// session any connection shows. Each session a device names is `seen`, which drops its waiting
// pushes (ADR 0060 § 2.5). `presence.set`'s `visible` (ADR 0060 § 5) is no longer read (ADR 0061
// § 4.2).

export interface Presence {
  // `connection` is the channel's peer object, which lives as long as the channel.
  set: (connection: object, session: string | null) => void;
  gone: (connection: object) => void;
  viewing: (session: string) => boolean;
}

const leaseMs = 90_000;

export const createPresence = (
  now: () => number = Date.now,
  seen: (session: string) => void = () => {},
): Presence => {
  const shown = new Map<object, { session: string; at: number }>();
  return {
    set: (connection, session) => {
      if (session === null) {
        shown.delete(connection);
        return;
      }
      shown.set(connection, { session, at: now() });
      seen(session);
    },
    gone: (connection) => {
      shown.delete(connection);
    },
    viewing: (session) => {
      const fresh = now() - leaseMs;
      for (const [connection, report] of shown) {
        if (report.at < fresh) shown.delete(connection);
        else if (report.session === session) return true;
      }
      return false;
    },
  };
};
