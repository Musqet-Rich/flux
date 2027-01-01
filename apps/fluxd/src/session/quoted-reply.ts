import type { Message, Reply } from '@flux/protocol';
import { isAgentCommand } from '@flux/protocol';

import { cutText } from '../cut-text.ts';
import { lineEnd } from '../line-end.ts';
import type { LogStore } from '../log/log-store.ts';
import type { MessageEntry } from '../log/message-at.ts';

// The quote only says which message is meant. Its agent has that one already, so it is never to be longer
// than what the operator says to it.
const mostLines = 20;
const mostText = 4000;

const without = (message: Message): Message => ({ ...message, reply: undefined });

const wordsOf = ({ kind, body }: MessageEntry): string => {
  if (kind === 'msg.agent' || body.text.trim() !== '') return body.text;
  return `With files: ${(body.attachments ?? []).map(({ name }) => name).join(', ')}`;
};

// Who wrote it, as a reply says it. Nothing if nobody did: what Flux itself says is not answered.
const writerOf = (one: MessageEntry): string | undefined => {
  if (one.kind === 'msg.agent') return 'agent';
  return one.body.from === 'flux' ? undefined : one.body.from;
};

const quote = (one: MessageEntry): Pick<Reply, 'text' | 'isCut'> => {
  const all = wordsOf(one).trim();
  const lines = cutText(all, mostText).split(lineEnd);
  return {
    text: lines.slice(0, mostLines).join('\n'),
    isCut: all.length > mostText || lines.length > mostLines || typeof one.body.whole === 'string',
  };
};

// A message as it came, with what the log of its session has of the one that it answers. Of what came with
// it only the place is believed. What is not there, or is no message of the agent, the operator or another
// session, is gone: the message goes all the same, and its agent is told so. Only an app can answer one,
// and a command goes alone, or it would be none any more.
const taken = (
  log: Pick<LogStore, 'messageAt'>,
  session: string,
  by: string,
  message: Message,
): Message => {
  if (!message.reply) return message;
  if (by.startsWith('session:') || isAgentCommand(message.text)) return without(message);
  const { log: of, seq } = message.reply.entry;
  const entry = { log: of, seq };
  const one = log.messageAt(session, entry);
  const from = one && writerOf(one);
  const found = one && from !== undefined ? { from, ...quote(one) } : { from: null, text: null };
  return { ...message, reply: { entry, ...found } };
};

export const quotedReply = { taken, without };
