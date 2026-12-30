import type { Connection } from '../connection/connection.ts';
import type { AttachedFiles } from '../files/attached-files.ts';
import { cutEnds } from './cut-ends.ts';
import type { Deliveries } from './deliveries.ts';
import type { Drafts } from './drafts.ts';
import type { Send } from './outbox.ts';

export interface ChatActions {
  // Whether there was anything to send.
  send: (session: string, text: string, mode: 'steer' | 'queue') => boolean;
  stop: (session: string, turn: string) => void;
  // Has its box look again at what holds the session up.
  goOn: (session: string) => void;
  // Of a message in the queue.
  sendNow: (session: string, message: string) => void;
  remove: (session: string, message: string) => void;
  // Of a message no box has acted on.
  withdraw: (session: string, send: string) => void;
  // `files`: of the message, if it was one. They need not go any further.
  dismiss: (command: string, files?: readonly string[]) => void;
  // Puts a message that was not sent back in the message box, below what is there already.
  writeAgain: (session: string, send: Pick<Send, 'id' | 'text' | 'files'>) => void;
}

// What the operator can do in a chat. What comes of it is in `connection.commands`, so nothing
// here waits for an answer.
export const chatActions = (
  { command, dismiss }: Pick<Connection, 'command' | 'dismiss'>,
  drafts: Drafts,
  { sending, withdrawing }: Pick<Deliveries, 'sending' | 'withdrawing'>,
  attached: Pick<AttachedFiles, 'of' | 'send' | 'clear' | 'stop' | 'putBack'>,
): ChatActions => ({
  send: (session, text, mode) => {
    const cut = cutEnds(text);
    if (cut === '' && attached.of(session).now().length === 0) return false;
    const files = attached.send(session);
    const message = { text: cut, ...(files.length > 0 && { attachments: files }) };
    sending(command('session.send', session, { message, mode }));
    attached.clear(
      session,
      files.map(({ id }) => id),
    );
    return true;
  },
  stop: (session, turn) => {
    command('session.stop', session, { turn });
  },
  goOn: (session) => {
    command('session.continue', session, {});
  },
  sendNow: (session, message) => {
    command('queue.now', session, { message });
  },
  remove: (session, message) => {
    command('queue.remove', session, { message });
  },
  withdraw: (session, send) => {
    withdrawing(send, command('cancel', session, { command: send }));
  },
  dismiss: (id, files = []) => {
    attached.stop(files);
    dismiss(id);
  },
  writeAgain: (session, { id, text, files }) => {
    const draft = drafts.of(session);
    const before = draft.now();
    draft.set([before, text].filter((one) => one.trim() !== '').join('\n'));
    attached.putBack(
      session,
      files.map((one) => one.id),
    );
    dismiss(id);
  },
});
