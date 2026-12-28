import type { SessionRow } from '@flux/protocol';
import { settings } from '@flux/protocol';

import type { SessionsView } from '../connection/session-list.ts';
import type { Inbox } from '../list/inbox.ts';
import { inbox } from '../list/inbox.ts';
import type { Standing } from '../list/standing.ts';
import { standing } from '../list/standing.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { LineText } from '../page/line-text.ts';
import { lineText } from '../page/line-text.ts';
import { useHold } from './useHold.ts';
import { useWatched } from './useWatched.ts';

// The settings in force are not here yet, so this one is at its default and the Director unknown.
const settleAfter = settings.resolve('settle-after', undefined, 'full') ?? 'off';
const director: string | undefined = undefined;

export interface InboxView {
  inbox: Inbox;
  state: SessionsView['state'];
  now: number;
  director: string | undefined;
  text: LineText;
  // The session that is open, if it is in the list.
  found: { row: SessionRow; standing: Standing } | undefined;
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
  const view = useWatched(parts.connection.sessions);
  const now = useWatched(parts.clock);
  const judge = { now, settleAfter, director };
  const row = view.sessions.find((one) => one.session === session);
  const found = row === undefined ? undefined : { row, standing: standing(row, judge) };
  const { hold, release } = useHold(held, found?.standing);
  return {
    inbox: inbox(view.sessions, { ...judge, hold }),
    state: view.state,
    now,
    director,
    text: lineText(line, view),
    found,
    release,
  };
};
