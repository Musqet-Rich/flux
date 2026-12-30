import type { ReactElement } from 'react';
import { memo } from 'react';

import type { ChatItem } from '../chat/chat-items.ts';
import { commandFacts } from '../chat/command-facts.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import type { ChatFileParts } from './ChatMessage.tsx';
import { ChatMessage } from './ChatMessage.tsx';
import { ItemGuard } from './ItemGuard.tsx';

interface OneProps {
  item: ChatItem;
  session: string;
  read: ReadWhole;
  parts: ChatFileParts;
  // It was to be withdrawn, and could not be any more.
  isLate: boolean;
}

const Drawn = ({ item, isLate, ...rest }: OneProps): ReactElement => (
  <div className="item">
    <ItemGuard of={item} instead={<p className="fact muted">This message cannot be shown.</p>}>
      <ChatMessage item={item} {...rest} />
      {isLate ? <output className="small muted">{commandFacts.tooLate}</output> : null}
    </ItemGuard>
  </div>
);
const One = memo(Drawn);

interface Props extends Omit<OneProps, 'item' | 'isLate'> {
  items: readonly ChatItem[];
  late: ReadonlySet<string>;
}

const All = ({ items, late, ...rest }: Props): ReactElement => (
  <>
    {items.map((item) => (
      <One
        key={item.key}
        item={item}
        {...rest}
        isLate={item.kind === 'said' && late.has(item.id)}
      />
    ))}
  </>
);

// What is in the log. It is left alone while the operator types or the agent writes, and the
// browser does not draw what is out of sight (`.item` in `styles/chat.css`), so a chat of thousands
// stays quick.
export const ChatHistory = memo(All);
