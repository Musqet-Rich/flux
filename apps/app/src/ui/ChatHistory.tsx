import type { ReactElement } from 'react';
import { memo } from 'react';

import type { ChatItem } from '../chat/chat-items.ts';
import { commandFacts } from '../chat/command-facts.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import { ChatMessage } from './ChatMessage.tsx';
import { ItemGuard } from './ItemGuard.tsx';

interface OneProps {
  item: ChatItem;
  read: ReadWhole;
  // It was to be withdrawn, and could not be any more.
  isLate: boolean;
}

const Drawn = ({ item, read, isLate }: OneProps): ReactElement => (
  <div className="item">
    <ItemGuard of={item} instead={<p className="fact muted">This message cannot be shown.</p>}>
      <ChatMessage item={item} read={read} />
      {isLate ? <output className="small muted">{commandFacts.tooLate}</output> : null}
    </ItemGuard>
  </div>
);
const One = memo(Drawn);

interface Props {
  items: readonly ChatItem[];
  late: ReadonlySet<string>;
  read: ReadWhole;
}

const All = ({ items, late, read }: Props): ReactElement => (
  <>
    {items.map((item) => (
      <One
        key={item.key}
        item={item}
        read={read}
        isLate={item.kind === 'said' && late.has(item.id)}
      />
    ))}
  </>
);

// What is in the log. It is left alone while the operator types or the agent writes, and the
// browser does not draw what is out of sight (`.item` in `styles/chat.css`), so a chat of thousands
// stays quick.
export const ChatHistory = memo(All);
