import type { ReactElement } from 'react';
import { memo } from 'react';

import type { ChatItem } from '../chat/chat-items.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import { ChatMessage } from './ChatMessage.tsx';
import { ItemGuard } from './ItemGuard.tsx';

interface OneProps {
  item: ChatItem;
  read: ReadWhole;
}

const Drawn = ({ item, read }: OneProps): ReactElement => (
  <div className="item">
    <ItemGuard of={item} instead={<p className="fact muted">This message cannot be shown.</p>}>
      <ChatMessage item={item} read={read} />
    </ItemGuard>
  </div>
);
const One = memo(Drawn);

const All = ({ items, read }: { items: readonly ChatItem[]; read: ReadWhole }): ReactElement => (
  <>
    {items.map((item) => (
      <One key={item.key} item={item} read={read} />
    ))}
  </>
);

// What is in the log. It is left alone while the operator types or the agent writes, and the
// browser does not draw what is out of sight (`.item` in `styles/chat.css`), so a chat of thousands
// stays quick.
export const ChatHistory = memo(All);
