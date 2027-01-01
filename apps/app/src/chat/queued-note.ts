import type { QueueItem } from '@flux/protocol';

import type { Names } from './name-text.ts';
import { nameText } from './name-text.ts';
import { senderOf } from './sender-of.ts';

const whoOf = (item: QueueItem, names: Names): string => {
  const sender = senderOf(item.from);
  if (sender === 'operator') return '';
  return ` From ${sender === 'flux' ? 'Flux' : nameText.text(sender, names)}.`;
};

// How a message that waits stands, and whose it is.
export const queuedNote = (item: QueueItem, names: Names): string => {
  const { status, mode, onlyToKnow } = item;
  const who = whoOf(item, names);
  if (onlyToKnow === true) {
    return `Only to be known. It goes with the next message that starts a turn.${who}`;
  }
  const what = mode === 'steer' ? 'Steer' : 'Queued';
  if (status === 'held') return `${what}. Held until you write or send it.${who}`;
  return `${what}. ${mode === 'steer' ? 'Read as soon as it can be.' : 'Waits for its turn.'}${who}`;
};
