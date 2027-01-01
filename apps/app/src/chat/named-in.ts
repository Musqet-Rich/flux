import type { Reply } from '@flux/protocol';

import type { Brings, ChatItem, Doer } from './chat-item.ts';
import { senderOf } from './sender-of.ts';

const ofDoer = (doer: Doer | 'flux' | undefined): string[] =>
  typeof doer === 'object' ? [doer.session] : [];
const ofBrings = (brings: Brings | undefined): string[] =>
  (brings?.reports ?? []).map(({ session }) => session);

const ofReply = (reply: Reply | null | undefined): string[] =>
  typeof reply?.from === 'string' ? ofDoer(senderOf(reply.from)) : [];

const sessionsOf = (item: ChatItem): string[] => {
  if (item.kind === 'said') {
    return [...ofDoer(item.from), ...ofBrings(item.brings), ...ofReply(item.reply)];
  }
  if (item.kind === 'wake') return ofBrings(item.brings);
  if (item.kind === 'stopped') return [...ofDoer(item.by), ...ofDoer(item.startedBy)];
  return [];
};

// The sessions that a chat speaks of.
export const namedIn = (items: readonly ChatItem[]): ReadonlySet<string> =>
  new Set(items.flatMap((item) => sessionsOf(item)));
