import type { KnownEntry, Message, Reply } from '@flux/protocol';
import { isAgentCommand } from '@flux/protocol';

const mostLines = 20;
const mostText = 4000;

const quote = (from: string, all: string): Omit<Reply, 'entry'> => {
  const text = all.trim().slice(0, mostText).split('\n').slice(0, mostLines).join('\n');
  return { from, text, isCut: text !== all.trim() };
};

const found = (one: KnownEntry | undefined): Omit<Reply, 'entry'> => {
  if (one?.kind === 'msg.agent') return quote('agent', one.body.text);
  if (one?.kind === 'msg.user' && one.body.from !== 'flux') {
    return quote(one.body.from, one.body.text);
  }
  return { from: null, text: null };
};

// A message with the words of the one that it answers, from what this box has of its session, and of what
// the app said there only the place. A command goes alone (2-messages-versions, 2.5).
const taken = (entries: readonly KnownEntry[], message: Message): Message => {
  const { reply, ...rest } = message;
  if (!reply || isAgentCommand(message.text)) return rest;
  const { log, seq } = reply.entry;
  const one = entries.find((entry) => entry.log === log && entry.seq === seq);
  return { ...rest, reply: { entry: { log, seq }, ...found(one) } };
};

// What the message says once it is changed to this. It answers what it did.
const edited = (before: Message | null | undefined, next: Message): Message => ({
  ...next,
  reply: isAgentCommand(next.text) ? null : before?.reply,
});

export const answeredMessage = { taken, edited };
