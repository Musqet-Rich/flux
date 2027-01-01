import type { CommandArgs, Message, Reply } from '@flux/protocol';
import { commands, isAgentCommand } from '@flux/protocol';

import type { Connection } from '../connection/connection.ts';
import type { AttachedFiles } from '../files/attached-files.ts';
import { bringBack } from './bring-back.ts';
import { cutEnds } from './cut-ends.ts';
import type { Deliveries } from './deliveries.ts';
import type { Drafts } from './drafts.ts';
import type { Send } from './outbox.ts';
import { whenDone } from './when-done.ts';

export interface ChatActions {
  // Whether there was anything to send. What it answers goes with it, but a command for the agent goes alone,
  // and then that stays for the next message.
  send: (session: string, text: string, mode: 'steer' | 'queue') => boolean;
  // The next message answers this one, in place of any other. Nothing: it answers none.
  reply: (session: string, to?: Reply) => void;
  // One of the answers that the agent offers. What is written and attached stays for the next message.
  answer: (session: string, text: string, mode: 'steer' | 'queue') => void;
  stop: (session: string, turn: string) => void;
  // Its model or effort. What is left out stays, and `null` is back to the default.
  choose: (session: string, choice: CommandArgs['session.model']) => void;
  // "Compact now", with what the summary must hold on to if anything was said, or taken back.
  compact: (session: string, ask: CommandArgs['session.compact']) => void;
  // The agent begins anew. To be asked about first.
  clear: (session: string) => void;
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
  // Puts a message that was not sent back in the message box, with what it answers and below what is there
  // already. Says whether it did: if it does not fit there (`bring-back.ts`), all stays as it is.
  writeAgain: (session: string, send: Pick<Send, 'id' | 'text' | 'files' | 'reply'>) => boolean;
  // Puts a text there in the same way.
  writeOn: (session: string, text: string, reply: Reply | undefined) => boolean;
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

const changing = (
  connection: Pick<Connection, 'command' | 'commands' | 'dismiss'>,
): Pick<ChatActions, 'choose' | 'compact' | 'clear' | 'removeWorktree'> => {
  // What became of an earlier one says nothing of this one, and would stay after it.
  const again: Connection['command'] = (name, session, args) => {
    for (const one of connection.commands.now()) {
      if (one.name === name && one.to === session) connection.dismiss(one.id);
    }
    return connection.command(name, session, args);
  };
  return {
    choose: (session, choice) => {
      again('session.model', session, choice);
    },
    compact: (session, ask) => {
      again('session.compact', session, ask);
    },
    clear: (session) => {
      again('session.clear', session, {});
    },
    removeWorktree: (session) => {
      again('worktree.remove', session, {});
    },
  };
};

// Only the place is named, as the box takes the words from its own log. One that does not know of answers
// would send the message without, and has to refuse it.
const answering = (
  text: string,
  reply: Reply | undefined,
): { more: Pick<Message, 'reply'>; needs: readonly string[] | undefined } =>
  reply === undefined || isAgentCommand(text)
    ? { more: {}, needs: undefined }
    : { more: { reply: { entry: reply.entry } }, needs: ['reply'] };

const sending = (
  connection: Pick<Connection, 'command' | 'sessions'>,
  drafts: Drafts,
  deliveries: Pick<Deliveries, 'sending'>,
  attached: Pick<AttachedFiles, 'of' | 'send' | 'clear'>,
): Pick<ChatActions, 'send'> => ({
  send: (session, text, mode) => {
    const cut = cutEnds(text);
    if (cut === '' && attached.of(session).now().length === 0) return false;
    const owner = connection.sessions.now().sessions.find((one) => one.session === session)?.owner;
    const files = attached.send(session, owner);
    const chosen = drafts.replyOf(session);
    const { more, needs } = answering(cut, chosen.now());
    const message = { text: cut, ...(files.length > 0 && { attachments: files }), ...more };
    deliveries.sending(connection.command('session.send', session, { message, mode }, needs));
    if (needs !== undefined) chosen.set(undefined);
    attached.clear(
      session,
      files.map(({ id }) => id),
    );
    return true;
  },
});

// What the operator can do in a chat. What comes of it is in `connection.commands`, so nothing
// here waits for an answer.
export const chatActions = (
  connection: Pick<Connection, 'command' | 'commands' | 'dismiss' | 'sessions'>,
  drafts: Drafts,
  deliveries: Pick<Deliveries, 'sending' | 'withdrawing'>,
  attached: Pick<AttachedFiles, 'of' | 'send' | 'clear' | 'stop' | 'putBack'>,
): ChatActions => ({
  ...sending(connection, drafts, deliveries, attached),
  reply: (session, to) => {
    drafts.replyOf(session).set(to);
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
  writeAgain: (session, { id, text, files, reply }) => {
    if (!bringBack.bring({ drafts, attached }, session, text, reply)) return false;
    attached.putBack(
      session,
      files.map((one) => one.id),
    );
    connection.dismiss(id);
    return true;
  },
  writeOn: (session, text, reply) => bringBack.bring({ drafts, attached }, session, text, reply),
});
