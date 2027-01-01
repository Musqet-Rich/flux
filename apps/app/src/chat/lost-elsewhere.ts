import type { CommandArgs, SessionRow } from '@flux/protocol';

import type { ListedCommand } from '../connection/commander.ts';
import { commandFacts } from './command-facts.ts';

const { asOf, isLost, sendNote, failureText, argsOf } = commandFacts;

// Something that did not work, for a place outside its session.
export interface Lost {
  id: string;
  session: string;
  // Missing if the session is not in the list, such as one that was deleted.
  title: string | undefined;
  // Of a message.
  text: string | undefined;
  note: string;
}

// A message may be nothing but its files.
const textOf = ({ text, attachments }: CommandArgs['session.send']['message']): string => {
  const names = (attachments ?? []).map(({ name }) => name);
  return [text, ...(names.length > 0 ? [`With ${names.join(', ')}`] : [])]
    .filter((one) => one !== '')
    .join('\n');
};

// Said where it was asked for, on the page of its box.
const saidElsewhere: ReadonlySet<ListedCommand['name']> = new Set(['box.update']);

// All that did not work, but for the session whose chat is on screen and says so itself, and for
// messages that are in their chat all the same.
export const lostElsewhere = (
  all: readonly ListedCommand[],
  sessions: readonly Pick<SessionRow, 'session' | 'title'>[],
  shown: string | undefined,
  { now, arrived }: { now: number; arrived: ReadonlySet<string> },
): readonly Lost[] =>
  all
    .map((one) => asOf(now, one))
    .filter(({ id, to, state }) => isLost(state) && to !== shown && !arrived.has(id))
    .filter(({ name }) => !saidElsewhere.has(name))
    .map((one) => {
      const { id, to, state } = one;
      const send = argsOf(one, 'session.send');
      return {
        id,
        session: to,
        title: sessions.find(({ session }) => session === to)?.title,
        text: send && textOf(send.message),
        note:
          send === undefined
            ? failureText(one)
            : sendNote(state, true, (send.message.reply ?? undefined) !== undefined),
      };
    });
