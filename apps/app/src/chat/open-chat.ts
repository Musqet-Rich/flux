import type { Place as LogPlace } from '@flux/protocol';

import type { Connection } from '../connection/connection.ts';
import type { SessionFeed, SessionView } from '../connection/live-session.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { Place } from '../page/place-address.ts';

export interface OpenChat {
  session: string;
  view: SessionView;
}

export interface Chat extends Watched<OpenChat | null> {
  // `until`: a message further back that is wanted.
  loadOlder: (until?: LogPlace) => void;
}

// Follows the session that is open, and leaves it when another is opened. Not tied to a screen, so
// that drawing a screen again never loads anything twice.
export const openChat = (
  connection: Pick<Connection, 'follow'>,
  navigation: Watched<Place>,
): Chat => {
  const open = watched<OpenChat | null>(null);
  let feed: SessionFeed | undefined;
  let stop: (() => void) | undefined;

  const look = (): void => {
    const { session } = navigation.now();
    if (session === open.now()?.session) return;
    stop?.();
    feed?.close();
    if (session === undefined) {
      feed = undefined;
      stop = undefined;
      open.set(null);
      return;
    }
    const next = connection.follow(session);
    const show = (): void => {
      open.set({ session, view: next.now() });
    };
    feed = next;
    stop = next.watch(show);
    show();
  };
  look();
  navigation.watch(look);

  return {
    now: open.now,
    watch: open.watch,
    loadOlder: (until) => {
      feed?.loadOlder(until);
    },
  };
};
