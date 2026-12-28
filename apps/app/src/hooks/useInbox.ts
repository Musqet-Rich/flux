import type { SessionsView } from '../connection/session-list.ts';
import type { FoundSession } from '../list/find-session.ts';
import { findSession } from '../list/find-session.ts';
import type { Inbox } from '../list/inbox.ts';
import { inbox } from '../list/inbox.ts';
import { shownSessions } from '../list/shown-sessions.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { LineText } from '../page/line-text.ts';
import { lineText } from '../page/line-text.ts';
import { missingText } from '../page/missing-text.ts';
import { valuesNow } from '../page/values-now.ts';
import { useHold } from './useHold.ts';
import { useWatched } from './useWatched.ts';

export interface InboxView {
  inbox: Inbox;
  state: SessionsView['state'];
  now: number;
  director: string | undefined;
  text: LineText;
  // The session that is open, if it is in the list.
  found: FoundSession | undefined;
  // Said in its place if it is not.
  missing: string | undefined;
  // What a normal send does.
  mode: 'steer' | 'queue';
  release: () => void;
}

// The list as it is now, and what to say of the line. `held` is the session that stays where it was
// in the list for as long as it is on screen.
export const useInbox = (
  parts: Pick<AppParts, 'connection' | 'clock'>,
  session: string | undefined,
  held: string | undefined,
): InboxView => {
  const line = useWatched(parts.connection);
  const view = shownSessions(useWatched(parts.connection.sessions));
  const now = useWatched(parts.clock);
  const inForce = useWatched(parts.connection.values);
  const { values } = inForce;
  const settleAfter = valuesNow.setting(values, 'settle-after') ?? 'off';
  const director = valuesNow.director(inForce);
  const judge = { now, settleAfter, director, leads: view.leads };
  const found = findSession(session, view.sessions, values, judge);
  const { hold, release } = useHold(held, found);
  return {
    inbox: inbox(view.sessions, { ...judge, hold }),
    state: view.state,
    now,
    director: director ?? undefined,
    text: lineText(line, view),
    found,
    missing: missingText(line, view),
    mode: valuesNow.setting(values, 'send') ?? 'steer',
    release,
  };
};
