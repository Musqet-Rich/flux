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
import { followTheme } from './follow-theme.ts';
import type { DeviceParts } from './device-parts.ts';
import { deviceParts } from './device-parts.ts';
import type { Screen } from './screen-of.ts';
import type { SettingChanges } from './setting-changes.ts';
import { settingChanges } from './setting-changes.ts';

// All that lives as long as the page does and not as long as a screen.
export interface AppParts extends Omit<Screen, 'lastMode' | 'push'>, ChatParts, DeviceParts {
  connection: Connection;
  // Why no box can be reached, if that is known.
  trouble: Seam['trouble'];
  // What the operator is asked about the members.
  questions: Seam['questions'];
  clock: BoxClock;
  places: InboxPlaces;
  // The one that is not there yet.
  fresh: NewSession;
  changes: SettingChanges;
  // Takes a pairing link that was typed. None in an app that pretends.
  takeLink?: (text: string) => boolean;
}

export const appParts = (
  connection: Connection,
  { lastMode, push, ...screen }: Screen,
  { trouble, questions }: Pick<Seam, 'trouble' | 'questions'> = {},
): AppParts => {
  const clock = boxClock(connection);
  const changes = settingChanges(connection);
  const chat = chatParts(connection, screen.navigation);
  followTheme(connection, changes, screen.look);
  return {
    ...screen,
    connection,
    trouble,
    questions,
    clock,
    places: inboxPlaces(connection, clock),
    ...chat,
    fresh: newSession({ connection, attached: chat.attached, ...screen }),
    changes,
    ...deviceParts(connection, { lastMode, push, isVisible: screen.isVisible }),
  };
};
