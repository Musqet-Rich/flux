// Which sessions the operator is looking at (ADR 0049): each device connection reports the
// session it shows, or none when it shows none or is hidden (`presence.set`). The box keeps one
// value per connection, drops it when the connection goes, and lets it lapse 90 seconds after it
// was last sent, since the relay never says when a tab is gone (create-device-channels.ts); a
// shown session is sent again every 30 seconds. The notifier sends no reply-as-status push for a
// session any connection shows. `visible: true` (ADR 0060 § 5), sent on each change and with the
// refresh, marks the last time the app was in the foreground, which counts as the operator being
// active.

export interface Presence {
  // `connection` is the channel's peer object, which lives as long as the channel.
  set: (connection: object, session: string | null, visible?: boolean) => void;
  gone: (connection: object) => void;
  viewing: (session: string) => boolean;
  // When a device last said the app was in the foreground; null if none has since the start.
  foregroundAt: () => number | null;
}

const leaseMs = 90_000;

export const createPresence = (now: () => number = Date.now): Presence => {
  const shown = new Map<object, { session: string; at: number }>();
  let foreground: number | null = null;
  return {
    set: (connection, session, visible) => {
      if (visible === true) foreground = now();
      if (session === null) shown.delete(connection);
      else shown.set(connection, { session, at: now() });
    },
    gone: (connection) => {
      shown.delete(connection);
    },
    viewing: (session) => {
      const fresh = now() - leaseMs;
      for (const [connection, seen] of shown) {
        if (seen.at < fresh) shown.delete(connection);
        else if (seen.session === session) return true;
      }
      return false;
    },
    foregroundAt: () => foreground,
  };
};
