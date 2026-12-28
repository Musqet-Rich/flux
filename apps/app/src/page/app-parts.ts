import type { ChatActions } from '../chat/chat-actions.ts';
import { chatActions } from '../chat/chat-actions.ts';
import type { Drafts } from '../chat/drafts.ts';
import { drafts } from '../chat/drafts.ts';
import type { Chat } from '../chat/open-chat.ts';
import { openChat } from '../chat/open-chat.ts';
import type { Connection } from '../connection/connection.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { inboxPlaces } from '../list/inbox-places.ts';
import type { BoxClock } from './box-clock.ts';
import { boxClock } from './box-clock.ts';
import type { Screen } from './screen-of.ts';

// All that lives as long as the page does and not as long as a screen.
export interface AppParts extends Screen {
  connection: Connection;
  clock: BoxClock;
  places: InboxPlaces;
  chat: Chat;
  drafts: Drafts;
  actions: ChatActions;
}

export const appParts = (connection: Connection, screen: Screen): AppParts => {
  const clock = boxClock(connection);
  const written = drafts();
  return {
    ...screen,
    connection,
    clock,
    places: inboxPlaces(connection, clock),
    chat: openChat(connection, screen.navigation),
    drafts: written,
    actions: chatActions(connection, written),
  };
};
