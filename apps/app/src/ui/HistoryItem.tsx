import type { ReactElement } from 'react';
import { memo } from 'react';

import type { ChatItem } from '../chat/chat-items.ts';
import { commandFacts } from '../chat/command-facts.ts';
import type { Goal } from '../chat/sought.ts';
import { useSoughtItem } from '../hooks/useSoughtItem.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import type { ChatFileParts } from './ChatMessage.tsx';
import { ChatMessage } from './ChatMessage.tsx';
import { ItemGuard } from './ItemGuard.tsx';

export interface HistoryItemProps {
  item: ChatItem;
  session: string;
  read: ReadWhole;
  parts: ChatFileParts;
  // It was to be withdrawn, and could not be any more.
  isLate: boolean;
  // If the operator looked for it.
  goal: Goal | undefined;
}

const Drawn = ({ item, isLate, goal, ...rest }: HistoryItemProps): ReactElement => (
  <div
    ref={useSoughtItem(goal)}
    className={goal ? 'item found-item' : 'item'}
    tabIndex={goal ? -1 : undefined}
  >
    <ItemGuard of={item} instead={<p className="fact muted">This message cannot be shown.</p>}>
      <ChatMessage item={item} {...rest} />
      {isLate ? <output className="small muted">{commandFacts.tooLate}</output> : null}
    </ItemGuard>
  </div>
);
// One thing in the history of a chat, drawn again only when something of it is another.
export const HistoryItem = memo(Drawn);
