import type { Attachment, Reply } from '@flux/protocol';

import type { ListedCommand } from '../connection/commander.ts';
import { commandFacts } from './command-facts.ts';
import type { DeliveriesView } from './deliveries.ts';

const { asOf, isLost, sendNote, failureText, argsOf, tooLate } = commandFacts;

// A message that is not in the chat or its queue yet, or never will be.
export interface Send {
  id: string;
  text: string;
  files: readonly Attachment[];
  // What it answers, as it was sent: no more than where that is.
  reply: Reply | undefined;
  // How it stands.
  note: string;
  // `open`: on its way, or taken by a box and not in the chat yet. `lost`: it was not sent, or nobody can say.
  state: 'open' | 'lost';
  // It is `lost`, and nobody can say whether its box has it.
  mayHaveCome: boolean;
  // While nobody has acted on it, it can be withdrawn.
  canWithdraw: boolean;
}

// Another command of this session that did not work.
export interface Failure {
  id: string;
  text: string;
}

export interface Outbox {
  sends: readonly Send[];
  failures: readonly Failure[];
  // Whether Stop was pressed for this turn, and nothing has come of it yet.
  isStopping: (turn: string) => boolean;
  // What was asked of this queued message and how that stands, if nothing has come of it yet.
  asked: (message: string) => string | undefined;
}

const queueArgs = (one: ListedCommand): { message: string } | undefined =>
  argsOf(one, 'queue.now') ?? argsOf(one, 'queue.edit') ?? argsOf(one, 'queue.remove');

const doing: Readonly<Partial<Record<ListedCommand['name'], string>>> = {
  'queue.now': 'Send now',
  'queue.edit': 'Your change',
  'queue.remove': 'Remove',
};

const askedText = ({ name, state }: ListedCommand, isUp: boolean): string => {
  const what = doing[name] ?? 'This';
  if (state.state === 'sending' && !isUp) return `${what} waits for a connection.`;
  if (state.state === 'accepted') return `${what} waits for its box.`;
  return `${what} is on its way.`;
};

// What the operator has asked of one session and is not done, whichever screen it was asked on. A
// message that has arrived is in the chat, and is not to be there twice.
export const outbox = (
  all: readonly ListedCommand[],
  { session, isUp, now }: { session: string; isUp: boolean; now: number },
  { sent, arrived, late }: DeliveriesView,
): Outbox => {
  const own = [...sent, ...all]
    .filter(({ to }) => to === session)
    .map((one) => asOf(now, one))
    .toSorted((a, b) => a.made - b.made);
  const open = own.filter(({ state }) => !isLost(state));
  const withdrawn = new Set(open.map((one) => argsOf(one, 'cancel')?.command));
  return {
    sends: own.flatMap((one): Send[] => {
      const args = argsOf(one, 'session.send');
      if (args === undefined || arrived.has(one.id)) return [];
      const { id, state } = one;
      const isLate = state.state === 'done' && late.has(id);
      const reply = args.message.reply ?? undefined;
      const note = isLate ? tooLate : sendNote(state, isUp, reply !== undefined);
      const waits = state.state === 'accepted' || state.state === 'sending';
      return [
        {
          id,
          text: args.message.text,
          files: args.message.attachments ?? [],
          reply,
          note: withdrawn.has(id) ? 'Being withdrawn' : note,
          state: isLost(state) ? 'lost' : 'open',
          mayHaveCome: state.state === 'no_answer',
          canWithdraw: waits && !withdrawn.has(id),
        },
      ];
    }),
    failures: own
      .filter(({ name, state }) => name !== 'session.send' && isLost(state))
      .map((one) => ({ id: one.id, text: failureText(one) })),
    isStopping: (turn) => open.some((one) => argsOf(one, 'session.stop')?.turn === turn),
    asked: (message) => {
      const last = open.findLast((one) => queueArgs(one)?.message === message);
      return last && askedText(last, isUp);
    },
  };
};
