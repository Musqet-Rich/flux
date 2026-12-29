import type { ChatActions } from '../chat/chat-actions.ts';
import { chatActions } from '../chat/chat-actions.ts';
import type { Deliveries } from '../chat/deliveries.ts';
import { deliveries } from '../chat/deliveries.ts';
import type { Drafts } from '../chat/drafts.ts';
import { drafts } from '../chat/drafts.ts';
import type { Chat } from '../chat/open-chat.ts';
import { openChat } from '../chat/open-chat.ts';
import type { Connection } from '../connection/connection.ts';
import type { Seam } from '../connection/seam.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { inboxPlaces } from '../list/inbox-places.ts';
import type { BoxClock } from './box-clock.ts';
import { boxClock } from './box-clock.ts';
import type { Screen } from './screen-of.ts';
import { sendMode } from './send-mode.ts';

// All that lives as long as the page does and not as long as a screen.
export interface AppParts extends Omit<Screen, 'lastMode'> {
  connection: Connection;
  // Why no box can be reached, if that is known.
  trouble: Seam['trouble'];
  // What the operator is asked about the members.
  questions: Seam['questions'];
  clock: BoxClock;
  places: InboxPlaces;
  chat: Chat;
  drafts: Drafts;
  deliveries: Deliveries;
  // What a normal send does.
  mode: ReturnType<typeof sendMode>;
  actions: ChatActions;
}

export const appParts = (
  connection: Connection,
  { lastMode, ...screen }: Screen,
  { trouble, questions }: Pick<Seam, 'trouble' | 'questions'> = {},
): AppParts => {
  const clock = boxClock(connection);
  const written = drafts();
  const chat = openChat(connection, screen.navigation);
  const sent = deliveries(connection, chat);
  return {
    ...screen,
    connection,
    trouble,
    questions,
    clock,
    places: inboxPlaces(connection, clock),
    chat,
    drafts: written,
    deliveries: sent,
    mode: sendMode(connection.values, lastMode),
    actions: chatActions(connection, written, sent),
  };
};
