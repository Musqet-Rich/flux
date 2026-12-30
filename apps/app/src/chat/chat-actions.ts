import type { CommandArgs, CommandName } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { Connection } from '../connection/connection.ts';
import type { AttachedFiles } from '../files/attached-files.ts';
import { cutEnds } from './cut-ends.ts';
import type { Deliveries } from './deliveries.ts';
import type { Drafts } from './drafts.ts';
import type { Send } from './outbox.ts';
import { whenDone } from './when-done.ts';

export interface ChatActions {
  // Whether there was anything to send.
  send: (session: string, text: string, mode: 'steer' | 'queue') => boolean;
  // One of the answers that the agent offers. What is written and attached stays for the next message.
  answer: (session: string, text: string, mode: 'steer' | 'queue') => void;
  stop: (session: string, turn: string) => void;
  // Its model or effort. What is left out stays, and `null` is back to the default.
  choose: (session: string, choice: CommandArgs['session.model']) => void;
  // Of a command or subagent that the agent left running.
  stopTask: (session: string, task: string) => void;
  // The folder of its own that Flux made for it.
  removeWorktree: (session: string) => void;
  // Has its box look again at what holds the session up.
  goOn: (session: string) => void;
  // Of a message in the queue.
  sendNow: (session: string, message: string) => void;
  // `files`: of the message. Once it is gone they need not go any further, here and in `withdraw`.
  remove: (session: string, message: string, files?: readonly string[]) => void;
  // Of a message no box has acted on.
  withdraw: (session: string, send: string, files?: readonly string[]) => void;
  // `files`: of the message, if it was one. They need not go any further.
  dismiss: (command: string, files?: readonly string[]) => void;
  // Puts a message that was not sent back in the message box, below what is there already.
  writeAgain: (session: string, send: Pick<Send, 'id' | 'text' | 'files'>) => void;
  // Puts a text there in the same way.
  writeOn: (session: string, text: string) => void;
}

// What ends a message before the agent has it. Its files need not go any further then.
const endings = (
  { command, dismiss }: Pick<Connection, 'command' | 'dismiss'>,
  { withdrawing }: Pick<Deliveries, 'withdrawing'>,
  attached: Pick<AttachedFiles, 'stop'>,
): Pick<ChatActions, 'remove' | 'withdraw' | 'dismiss'> => ({
  remove: (session, message, files = []) => {
    whenDone(command('queue.remove', session, { message }), () => {
      attached.stop(files);
    });
  },
  withdraw: (session, send, files = []) => {
    const sent = command('cancel', session, { command: send });
    withdrawing(send, sent);
    whenDone(sent, ({ answer }) => {
      if (commands.isAnswer('cancel', answer) && answer.inTime) attached.stop(files);
    });
  },
  dismiss: (id, files = []) => {
    attached.stop(files);
    dismiss(id);
  },
});

// What became of an earlier one says nothing of a new one, and would stay after it.
const insteadOf = (
  { commands: all, dismiss }: Pick<Connection, 'commands' | 'dismiss'>,
  session: string,
  wanted: CommandName,
): void => {
  for (const { id, name, to } of all.now()) {
    if (name === wanted && to === session) dismiss(id);
  }
};

const changing = (
  connection: Pick<Connection, 'command' | 'commands' | 'dismiss'>,
): Pick<ChatActions, 'choose' | 'removeWorktree'> => ({
  choose: (session, choice) => {
    insteadOf(connection, session, 'session.model');
    connection.command('session.model', session, choice);
  },
  removeWorktree: (session) => {
    insteadOf(connection, session, 'worktree.remove');
    connection.command('worktree.remove', session, {});
  },
});

// Below what is there already.
const writeOn = (drafts: Drafts, session: string, text: string): void => {
  const draft = drafts.of(session);
  const before = draft.now();
  draft.set([before, text].filter((one) => one.trim() !== '').join('\n'));
};

// What the operator can do in a chat. What comes of it is in `connection.commands`, so nothing
// here waits for an answer.
export const chatActions = (
  connection: Pick<Connection, 'command' | 'commands' | 'dismiss' | 'sessions'>,
  drafts: Drafts,
  deliveries: Pick<Deliveries, 'sending' | 'withdrawing'>,
  attached: Pick<AttachedFiles, 'of' | 'send' | 'clear' | 'stop' | 'putBack'>,
): ChatActions => ({
  send: (session, text, mode) => {
    const cut = cutEnds(text);
    if (cut === '' && attached.of(session).now().length === 0) return false;
    const owner = connection.sessions.now().sessions.find((one) => one.session === session)?.owner;
    const files = attached.send(session, owner);
    const message = { text: cut, ...(files.length > 0 && { attachments: files }) };
    deliveries.sending(connection.command('session.send', session, { message, mode }));
    attached.clear(
      session,
      files.map(({ id }) => id),
    );
    return true;
  },
  answer: (session, text, mode) => {
    deliveries.sending(
      connection.command('session.send', session, { message: { text: cutEnds(text) }, mode }),
    );
  },
  stop: (session, turn) => {
    connection.command('session.stop', session, { turn });
  },
  stopTask: (session, task) => {
    connection.command('task.stop', session, { task });
  },
  goOn: (session) => {
    connection.command('session.continue', session, {});
  },
  sendNow: (session, message) => {
    connection.command('queue.now', session, { message });
  },
  ...changing(connection),
  ...endings(connection, deliveries, attached),
  writeAgain: (session, { id, text, files }) => {
    writeOn(drafts, session, text);
    attached.putBack(
      session,
      files.map((one) => one.id),
    );
    connection.dismiss(id);
  },
  writeOn: (session, text) => {
    writeOn(drafts, session, text);
  },
});
