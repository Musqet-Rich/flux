import type { Entry, QueueItem } from '@flux/protocol';
import { commands, entryKinds } from '@flux/protocol';

import type { CommandState, ListedCommand, SentCommand } from '../connection/commander.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { OpenChat } from './open-chat.ts';

export interface DeliveriesView {
  // Messages that a box has taken, and that are not in their chat yet because it is still being
  // loaded. `connection.commands` has let them go.
  sent: readonly ListedCommand[];
  // The ids of messages that were in the chat or its queue. Whatever becomes of the command of
  // one, it has arrived.
  arrived: ReadonlySet<string>;
  // The ids of messages that were to be withdrawn, and had been read by then.
  late: ReadonlySet<string>;
}

export interface Deliveries extends Watched<DeliveriesView> {
  sending: (sent: SentCommand) => void;
  withdrawing: (message: string, sent: SentCommand) => void;
}

const idsIn = ({ entries, queue }: { entries: readonly Entry[]; queue: readonly QueueItem[] }) =>
  new Set([
    ...queue.map(({ id }) => id),
    ...entries.flatMap((entry) =>
      entryKinds.understands(entry) && entry.kind === 'msg.user' ? [entry.body.id] : [],
    ),
  ]);

// Tells once a command is done, with the answer to it.
const whenDone = (sent: SentCommand, tell: (state: CommandState & { state: 'done' }) => void) => {
  const stop = sent.watch(() => {
    const state = sent.now();
    if (state.state !== 'done') return;
    stop();
    tell(state);
  });
};

// What is known of the messages the operator sent, besides how their commands stand. It lives as
// long as the page, as a message can arrive while another session is open.
export const deliveries = (
  connection: Pick<Connection, 'commands'>,
  chat: Watched<OpenChat | null>,
): Deliveries => {
  const view = watched<DeliveriesView>({ sent: [], arrived: new Set(), late: new Set() });

  const look = (): void => {
    const open = chat.now();
    if (open === null) return;
    const { sent, arrived, late } = view.now();
    const isOpen = ({ to }: ListedCommand): boolean => to === open.session;
    const asked = [...sent, ...connection.commands.now()].filter(
      (one) => one.name === 'session.send' && isOpen(one) && !arrived.has(one.id),
    );
    if (asked.length === 0) return;
    const here = idsIn(open.view);
    const news = asked.map(({ id }) => id).filter((id) => here.has(id));
    // With all of the chat there, one that is not in it was taken out again.
    const isWhole = open.view.state === 'ready';
    const left = sent.filter((one) => !here.has(one.id) && !(isWhole && isOpen(one)));
    if (news.length === 0 && left.length === sent.length) return;
    view.set({ sent: left, arrived: new Set([...arrived, ...news]), late });
  };
  chat.watch(look);
  connection.commands.watch(look);

  return {
    now: view.now,
    watch: view.watch,
    sending: (sent) => {
      const listed = connection.commands.now().find(({ id }) => id === sent.id);
      if (listed === undefined) return;
      whenDone(sent, (state) => {
        const before = view.now();
        view.set({ ...before, sent: [...before.sent, { ...listed, state }] });
        look();
      });
    },
    withdrawing: (message, sent) => {
      whenDone(sent, ({ answer }) => {
        if (!commands.isAnswer('cancel', answer) || answer.inTime) return;
        const before = view.now();
        view.set({ ...before, late: new Set([...before.late, message]) });
      });
    },
  };
};
