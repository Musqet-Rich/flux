import type { Connection } from '../connection/connection.ts';
import type { Drafts } from './drafts.ts';
import type { Send } from './outbox.ts';

export interface ChatActions {
  // Whether there was anything to send.
  send: (session: string, text: string, mode: 'steer' | 'queue') => boolean;
  stop: (session: string, turn: string) => void;
  // Of a message in the queue.
  sendNow: (session: string, message: string) => void;
  remove: (session: string, message: string) => void;
  // Of a message no box has acted on.
  withdraw: (session: string, send: string) => void;
  dismiss: (command: string) => void;
  // Puts a message that was not sent back in the message box, below what is there already.
  writeAgain: (session: string, send: Pick<Send, 'id' | 'text'>) => void;
}

// What the operator can do in a chat. What comes of it is in `connection.commands`, so nothing
// here waits for an answer.
export const chatActions = (
  { command, dismiss }: Pick<Connection, 'command' | 'dismiss'>,
  drafts: Drafts,
): ChatActions => ({
  send: (session, text, mode) => {
    if (text.trim() === '') return false;
    command('session.send', session, { message: { text: text.trim() }, mode });
    return true;
  },
  stop: (session, turn) => {
    command('session.stop', session, { turn });
  },
  sendNow: (session, message) => {
    command('queue.now', session, { message });
  },
  remove: (session, message) => {
    command('queue.remove', session, { message });
  },
  withdraw: (session, send) => {
    command('cancel', session, { command: send });
  },
  dismiss,
  writeAgain: (session, { id, text }) => {
    const draft = drafts.of(session);
    const before = draft.now();
    draft.set(before.trim() === '' ? text : `${before}\n${text}`);
    dismiss(id);
  },
});
