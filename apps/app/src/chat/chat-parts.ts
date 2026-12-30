import type { Connection } from '../connection/connection.ts';
import type { FileParts } from '../files/file-parts.ts';
import { fileParts } from '../files/file-parts.ts';
import type { Navigation } from '../page/navigation.ts';
import type { Terminals } from '../terminal/terminals.ts';
import { terminals } from '../terminal/terminals.ts';
import type { BoxAnswers } from './box-answers.ts';
import { boxAnswers } from './box-answers.ts';
import type { ChatActions } from './chat-actions.ts';
import { chatActions } from './chat-actions.ts';
import type { Deliveries } from './deliveries.ts';
import { deliveries } from './deliveries.ts';
import type { Chat } from './open-chat.ts';
import { openChat } from './open-chat.ts';
import type { Sought } from './sought.ts';
import { sought } from './sought.ts';
import type { WrittenParts } from './written-parts.ts';
import { writtenParts } from './written-parts.ts';

export interface ChatParts extends FileParts, WrittenParts {
  chat: Chat;
  sought: Sought;
  deliveries: Deliveries;
  actions: ChatActions;
  // What the operator says about the accounts of a box.
  answers: BoxAnswers;
  // What was typed and said at the terminals beside the chats.
  terminals: Terminals;
}

// What a chat has besides its screen: all of it lives as long as the page.
export const chatParts = (connection: Connection, navigation: Navigation): ChatParts => {
  const files = fileParts(connection);
  const written = writtenParts(connection);
  const chat = openChat(connection, navigation);
  const sent = deliveries(connection, chat);
  return {
    ...files,
    ...written,
    chat,
    sought: sought(chat),
    deliveries: sent,
    actions: chatActions(connection, written.drafts, sent, files.attached),
    answers: boxAnswers(connection),
    terminals: terminals(connection),
  };
};
