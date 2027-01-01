import type { Reply } from '@flux/protocol';

import type { ChatItem } from './chat-item.ts';
import { firstLine } from './first-line.ts';

// Enough for the one line that is shown of it. The box takes the words for the agent from its own log.
const longest = 300;

const shortLine = (text: string): string =>
  firstLine(text)
    .slice(0, longest)
    .replace(/[\uD800-\uDBFF]$/u, '');

const wordsOf = ({ words, files }: Extract<ChatItem, { kind: 'said' }>): string =>
  words.text.trim() === '' ? `With files: ${files.map(({ name }) => name).join(', ')}` : words.text;

// An item is named by the place of its entry.
const placeOf = ({ key }: ChatItem): Reply['entry'] => {
  const [log = '', seq] = key.split(' ');
  return { log, seq: Number(seq) };
};

// What a message says of this one if it answers it. Nothing if it cannot: only an answer of the agent, a
// message of the operator and one of another session can be answered (2-messages-versions, 2.5).
export const replyTo = (item: ChatItem): Reply | undefined => {
  const entry = placeOf(item);
  if (item.kind === 'answer') return { entry, from: 'agent', text: shortLine(item.words.text) };
  if (item.kind !== 'said' || item.from === 'flux') return undefined;
  const from = item.from === 'operator' ? item.from : `session:${item.from.session}`;
  return { entry, from, text: shortLine(wordsOf(item)) };
};
