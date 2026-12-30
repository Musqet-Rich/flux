import type { CommandArgs } from '@flux/protocol';

import type { Connection } from '../connection/connection.ts';
import { cutEnds } from './cut-ends.ts';
import type { Deliveries } from './deliveries.ts';
import type { Drafts } from './drafts.ts';
import type { Send } from './outbox.ts';

export interface ChatActions {
  // Whether there was anything to send.
  send: (session: string, text: string, mode: 'steer' | 'queue') => boolean;
  stop: (session: string, turn: string) => void;
  // Its model or effort. What is left out stays, and `null` is back to the default.
  choose: (session: string, choice: CommandArgs['session.model']) => void;
  // Has its box look again at what holds the session up.
  goOn: (session: string) => void;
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
  { command, commands, dismiss }: Pick<Connection, 'command' | 'commands' | 'dismiss'>,
  drafts: Drafts,
  { sending, withdrawing }: Pick<Deliveries, 'sending' | 'withdrawing'>,
): ChatActions => ({
  send: (session, text, mode) => {
    const cut = cutEnds(text);
    if (cut === '') return false;
    sending(command('session.send', session, { message: { text: cut }, mode }));
    return true;
  },
  stop: (session, turn) => {
    command('session.stop', session, { turn });
  },
  choose: (session, choice) => {
    // What became of an earlier one says nothing of this one, and would stay after it.
    for (const { id, name, to } of commands.now()) {
      if (name === 'session.model' && to === session) dismiss(id);
    }
    command('session.model', session, choice);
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
  dismiss,
  writeAgain: (session, { id, text }) => {
    const draft = drafts.of(session);
    const before = draft.now();
    draft.set(before.trim() === '' ? text : `${before}\n${text}`);
    dismiss(id);
  },
});
