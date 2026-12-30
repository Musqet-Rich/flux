import type { Doer } from './chat-item.ts';

const prefix = 'session:';

// Who sent a message, by its `from`.
export const senderOf = (from: string): Doer | 'flux' => {
  if (from === 'operator' || from === 'flux') return from;
  return { session: from.slice(prefix.length) };
};
