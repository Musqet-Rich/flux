import type { ChatParts } from '../chat/chat-parts.ts';
import { chatParts } from '../chat/chat-parts.ts';
import type { Connection } from '../connection/connection.ts';
import type { Seam } from '../connection/seam.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { inboxPlaces } from '../list/inbox-places.ts';
import type { NewSession } from '../new/new-session.ts';
import { newSession } from '../new/new-session.ts';
import type { BoxClock } from './box-clock.ts';
import { boxClock } from './box-clock.ts';
import type { ChangeParts } from './change-parts.ts';
import { changeParts } from './change-parts.ts';
import { followTheme } from './follow-theme.ts';
import type { DeviceParts } from './device-parts.ts';
import { deviceParts } from './device-parts.ts';
import type { Screen } from './screen-of.ts';

// All that lives as long as the page does and not as long as a screen.
export interface AppParts
  extends Omit<Screen, 'lastMode' | 'push'>, ChatParts, ChangeParts, DeviceParts {
  connection: Connection;
  // Why no box can be reached, if that is known.
  trouble: Seam['trouble'];
  // What the operator is asked about the members.
  questions: Seam['questions'];
  clock: BoxClock;
  places: InboxPlaces;
  // The one that is not there yet.
  fresh: NewSession;
  // Takes a pairing link that was typed. None in an app that pretends.
  takeLink?: (text: string) => boolean;
}

export const appParts = (
  connection: Connection,
  { lastMode, push, served, ...screen }: Screen & Pick<DeviceParts, 'served'>,
  { trouble, questions }: Pick<Seam, 'trouble' | 'questions'> = {},
): AppParts => {
  const clock = boxClock(connection);
  const changed = changeParts(connection);
  const chat = chatParts(connection, screen.navigation);
  const places = inboxPlaces(connection, clock);
  followTheme(connection, changed.changes, screen.look);
  return {
    ...screen,
    connection,
    trouble,
    questions,
    clock,
    places,
    ...chat,
    fresh: newSession({
      connection,
      attached: chat.attached,
      ...screen,
    }),
    ...changed,
    ...deviceParts(connection, { lastMode, push, served, isVisible: screen.isVisible }),
  };
};
