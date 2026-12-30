import type { Brings, ChatItem, Doer } from './chat-item.ts';

const ofDoer = (doer: Doer | 'flux' | undefined): string[] =>
  typeof doer === 'object' ? [doer.session] : [];
const ofBrings = (brings: Brings | undefined): string[] =>
  (brings?.reports ?? []).map(({ session }) => session);

const sessionsOf = (item: ChatItem): string[] => {
  if (item.kind === 'said') return [...ofDoer(item.from), ...ofBrings(item.brings)];
  if (item.kind === 'wake') return ofBrings(item.brings);
  if (item.kind === 'stopped') return [...ofDoer(item.by), ...ofDoer(item.startedBy)];
  return [];
};

// The sessions that a chat speaks of.
export const namedIn = (items: readonly ChatItem[]): ReadonlySet<string> =>
  new Set(items.flatMap((item) => sessionsOf(item)));
