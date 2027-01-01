import type { Reply } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { setApart } from '../team/set-apart.ts';
import { oneLine } from './one-line.ts';
import { whoSpeaks } from './who-speaks.ts';

// Who somebody is for this agent, if it is in a team (`whoSpeaks.nameOf`).
type NameOf = (from: string) => string | undefined;

const gone = 'an earlier message that Flux does not have any more';

// Only the operator answers a message, so one of theirs is their own.
const whose = (from: string, nameOf: NameOf): string => {
  if (from === 'agent') return 'your earlier message';
  if (from === 'operator') return "the operator's own earlier message";
  // One that only a later version knows.
  if (!from.startsWith('session:')) return 'an earlier message';
  return `an earlier message from ${nameOf(from) ?? 'another session'}`;
};

interface Known {
  readonly from: string;
  readonly text: string;
}

const known = ({ from, text }: Reply): Known | undefined =>
  typeof from === 'string' && typeof text === 'string' ? { from, text } : undefined;

// What an agent is told in front of a message that answers another: whose that is, and its words, each line
// with a mark that no line of Flux has (6-director, 2).
const inFront = (log: LogStore, session: string, reply: Reply): string => {
  const it = known(reply);
  if (!it) return `In reply to ${gone}.`;
  const part = reply.isCut === true ? ', of which this is only the beginning' : '';
  const writer = whose(it.from, (from) => whoSpeaks.nameOf(log, session, { from }));
  return `In reply to ${writer}${part}:\n\n${setApart(it.text)}`;
};

// The same in one line, for a chat in which that message stands as well. Its words cannot leave their
// quotes.
const inShort = (reply: Reply, nameOf: NameOf): string => {
  const it = known(reply);
  return it
    ? `(In reply to ${whose(it.from, nameOf)}: "${oneLine(it.text).replaceAll('"', "'")}")`
    : `(In reply to ${gone}.)`;
};

export const replyWords = { inFront, inShort };
