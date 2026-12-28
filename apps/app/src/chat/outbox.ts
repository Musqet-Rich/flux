import type { Entry, QueueItem } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { ListedCommand } from '../connection/commander.ts';
import { commandFacts } from './command-facts.ts';

const { asOf, isLost, sendNote, failureText, argsOf } = commandFacts;

// A message that is not in the chat or its queue yet, or never will be.
export interface Send {
  id: string;
  text: string;
  // How it stands.
  note: string;
  // `open`: on its way. `lost`: it was not sent, or nobody can say.
  state: 'open' | 'lost';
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
  // Whether something was asked of this queued message, and nothing has come of it yet.
  isAsked: (message: string) => boolean;
}

// The ids of the messages that are already in the chat. An answer to the command may still be on
// its way then, and the message is not to be there twice.
const arrived = (entries: readonly Entry[], queue: readonly QueueItem[]): ReadonlySet<string> =>
  new Set([
    ...queue.map(({ id }) => id),
    ...entries.flatMap((entry) =>
      entryKinds.understands(entry) && entry.kind === 'msg.user' ? [entry.body.id] : [],
    ),
  ]);

// What the operator has asked of one session and is not done, whichever screen it was asked on.
export const outbox = (
  all: readonly ListedCommand[],
  { session, isUp, now }: { session: string; isUp: boolean; now: number },
  { entries, queue }: { entries: readonly Entry[]; queue: readonly QueueItem[] },
): Outbox => {
  const own = all.filter(({ to }) => to === session).map((one) => asOf(now, one));
  const open = own.filter(({ state }) => !isLost(state));
  const withdrawn = new Set(open.map((one) => argsOf(one, 'cancel')?.command));
  const isThere = own.length === 0 ? new Set<string>() : arrived(entries, queue);
  return {
    sends: own.flatMap((one): Send[] => {
      const args = argsOf(one, 'session.send');
      if (args === undefined || isThere.has(one.id)) return [];
      const { id, state } = one;
      const waits = state.state === 'accepted' || state.state === 'sending';
      return [
        {
          id,
          text: args.message.text,
          note: withdrawn.has(id) ? 'Being withdrawn' : sendNote(state, isUp),
          state: isLost(state) ? 'lost' : 'open',
          canWithdraw: waits && !withdrawn.has(id),
        },
      ];
    }),
    failures: own
      .filter(({ name, state }) => name !== 'session.send' && isLost(state))
      .map((one) => ({ id: one.id, text: failureText(one) })),
    isStopping: (turn) => open.some((one) => argsOf(one, 'session.stop')?.turn === turn),
    isAsked: (message) =>
      open.some(
        (one) =>
          argsOf(one, 'queue.now')?.message === message ||
          argsOf(one, 'queue.remove')?.message === message,
      ),
  };
};
