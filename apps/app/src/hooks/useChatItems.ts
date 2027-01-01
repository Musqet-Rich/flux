import type { Reply } from '@flux/protocol';
import { useMemo } from 'react';

import type { ChatItem } from '../chat/chat-item.ts';
import { chatItems } from '../chat/chat-items.ts';
import type { Names } from '../chat/name-text.ts';
import type { SessionView } from '../connection/live-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useNames } from './useNames.ts';

export interface ChatItems {
  // The same list for as long as no entry comes, so that the history is not drawn again.
  items: readonly ChatItem[];
  // Of the sessions that are spoken of in it.
  names: Names;
}

// What there is to show of the log of a session.
export const useChatItems = (
  parts: Pick<AppParts, 'connection'>,
  { entries, beside, queue }: SessionView,
  // What the next message answers.
  chosen: Reply | undefined,
): ChatItems => {
  const items = useMemo(() => chatItems(entries, beside), [entries, beside]);
  return { items, names: useNames(parts, items, queue, chosen) };
};
