import type { ReactElement } from 'react';
import { memo } from 'react';

import type { ChatItem } from '../chat/chat-item.ts';
import { commandFacts } from '../chat/command-facts.ts';
import { useSoughtItem } from '../hooks/useSoughtItem.ts';
import type { ChatItemProps } from './chat-item-props.ts';
import { ChatMessage } from './ChatMessage.tsx';
import { ItemGuard } from './ItemGuard.tsx';

export interface HistoryItemProps extends ChatItemProps {
  item: ChatItem;
  // It was to be withdrawn, and could not be any more.
  isLate: boolean;
}

const Drawn = ({ item, isLate, goal, ...rest }: HistoryItemProps): ReactElement => (
  <div
    ref={useSoughtItem(goal)}
    className={goal ? 'item found-item' : 'item'}
    tabIndex={goal ? -1 : undefined}
  >
    <ItemGuard of={item} instead={<p className="fact muted">This message cannot be shown.</p>}>
      <ChatMessage {...{ item, goal }} {...rest} />
      {isLate ? <output className="small muted">{commandFacts.tooLate}</output> : null}
    </ItemGuard>
  </div>
);
// One thing in the history of a chat, drawn again only when something of it is another.
export const HistoryItem = memo(Drawn);
