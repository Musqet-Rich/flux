import type { ChatActions } from '../src/chat/chat-actions.ts';
import { chatActions } from '../src/chat/chat-actions.ts';
import { deliveries } from '../src/chat/deliveries.ts';
import type { Drafts } from '../src/chat/drafts.ts';
import { drafts } from '../src/chat/drafts.ts';
import { openChat } from '../src/chat/open-chat.ts';
import { Connection } from '../src/connection/connection.ts';
import { watched } from '../src/connection/watched.ts';
import { fileParts } from '../src/files/file-parts.ts';
import { HandSeam } from './hand-seam.ts';

interface ChatBench {
  seam: HandSeam;
  connection: Connection;
  written: Drafts;
  attached: ReturnType<typeof fileParts>['attached'];
  actions: ChatActions;
}

// What the operator can do in a chat, on a line that the test holds in its hand.
export const chatBench = (): ChatBench => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  const written = drafts();
  const nowhere = watched({ session: undefined, isChat: false });
  const sent = deliveries(connection, openChat(connection, nowhere));
  const { attached } = fileParts(connection);
  const actions = chatActions(connection, written, sent, attached);
  return { seam, connection, written, attached, actions };
};
