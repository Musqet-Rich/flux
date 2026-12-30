import type { SessionsView } from '../connection/session-list.ts';
import type { FoundSession } from '../list/find-session.ts';
import { findSession } from '../list/find-session.ts';
import type { Inbox } from '../list/inbox.ts';
import { inbox } from '../list/inbox.ts';
import type { ShownSessions } from '../list/shown-sessions.ts';
import { shownSessions } from '../list/shown-sessions.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { LineText } from '../page/line-text.ts';
import { valuesNow } from '../page/values-now.ts';
import { useHold } from './useHold.ts';
import { useLineText } from './useLineText.ts';
import { useWatched } from './useWatched.ts';

export interface InboxView {
  inbox: Inbox;
  deleted: ShownSessions['deleted'];
  state: SessionsView['state'];
  now: number;
  director: string | undefined;
  text: LineText;
  // The session that is open, if it is in the list.
  found: FoundSession | undefined;
  // Said in its place if it is not.
  missing: string | undefined;
  release: () => void;
}

// The list as it is now, and what to say of the line. `held` is the session that stays where it was
// in the list for as long as it is on screen.
export const useInbox = (
  parts: Pick<AppParts, 'connection' | 'clock' | 'trouble' | 'places'>,
  session: string | undefined,
  held: string | undefined,
): InboxView => {
  const now = useWatched(parts.clock);
  const put = useWatched(parts.places.order.put);
  const all = useWatched(parts.connection.sessions);
  const view = shownSessions(all, put, now);
  const inForce = useWatched(parts.connection.values);
  const { values } = inForce;
  const isDeleted = view.deleted.some(({ row }) => row.session === session);
  const { text, missing } = useLineText(parts, view, values, isDeleted);
  const settleAfter = valuesNow.setting(values, 'settle-after') ?? 'off';
  const director = valuesNow.director(inForce);
  const judge = { now, settleAfter, director, leads: view.leads };
  const found = findSession(session, view.known, values, judge);
  const { hold, release } = useHold(held, found);
  return {
    deleted: view.deleted,
    inbox: inbox(view.sessions, { ...judge, hold, everyone: all }),
    state: view.state,
    now,
    director: director ?? undefined,
    text,
    found,
    missing,
    release,
  };
};
