import type { Connection } from '../connection/connection.ts';
import type { Navigation } from '../page/navigation.ts';
import type { BoxAnswers } from './box-answers.ts';
import { boxAnswers } from './box-answers.ts';
import type { ChatActions } from './chat-actions.ts';
import { chatActions } from './chat-actions.ts';
import type { Deliveries } from './deliveries.ts';
import { deliveries } from './deliveries.ts';
import type { Drafts } from './drafts.ts';
import { drafts } from './drafts.ts';
import type { Chat } from './open-chat.ts';
import { openChat } from './open-chat.ts';

export interface ChatParts {
  chat: Chat;
  drafts: Drafts;
  deliveries: Deliveries;
  actions: ChatActions;
  // What the operator says about the accounts of a box.
  answers: BoxAnswers;
}

// What a chat has besides its screen: all of it lives as long as the page.
export const chatParts = (connection: Connection, navigation: Navigation): ChatParts => {
  const written = drafts();
  const chat = openChat(connection, navigation);
  const sent = deliveries(connection, chat);
  return {
    chat,
    drafts: written,
    deliveries: sent,
    actions: chatActions(connection, written, sent),
    answers: boxAnswers(connection),
  };
};
