import type { Reply } from '@flux/protocol';

import { firstLine } from './first-line.ts';
import type { Names } from './name-text.ts';
import { nameText } from './name-text.ts';
import { senderOf } from './sender-of.ts';

// The box looked and has no such message. Before it has taken one that was sent, nothing is said of it.
const isGone = ({ from, text }: Reply): boolean => from === null || text === null;

const whose = (from: string | null | undefined, names: Names): string => {
  if (from === 'agent') return 'the agent';
  if (from === 'operator') return 'your own message';
  // Nobody that is known here.
  if (from?.startsWith('session:') !== true) return 'an earlier message';
  const sender = senderOf(from);
  return sender === 'flux' ? 'an earlier message' : nameText.text(sender, names);
};

// Whom a message answers, in words.
const whom = (reply: Reply, names: Names): string =>
  isGone(reply)
    ? 'In reply to a message that Flux does not have any more'
    : `In reply to ${whose(reply.from, names)}`;

// The line of it that is shown.
const words = ({ text }: Reply): string => firstLine(text ?? '');

export const replyText = { isGone, whom, words };
