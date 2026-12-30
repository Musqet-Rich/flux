import type { ReactElement } from 'react';
import { memo } from 'react';

import type { ChatItem } from '../chat/chat-items.ts';
import type { Goal, Sought } from '../chat/sought.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { HistoryItemProps } from './HistoryItem.tsx';
import { HistoryItem } from './HistoryItem.tsx';
import { SoughtLine } from './SoughtLine.tsx';

interface Props extends Omit<HistoryItemProps, 'item' | 'isLate' | 'goal'> {
  items: readonly ChatItem[];
  late: ReadonlySet<string>;
  sought: Sought;
}

const isGoal = (item: ChatItem, goal: Goal | undefined): boolean => {
  if (goal?.state !== 'here') return false;
  const { place, message } = goal;
  return (
    item.key === `${place.log} ${String(place.seq)}` ||
    (message !== undefined && item.kind === 'said' && item.id === message)
  );
};

const All = ({ items, late, sought, ...rest }: Props): ReactElement => {
  const goal = useWatched(sought);
  const found = items.find((item) => isGoal(item, goal));
  return (
    <>
      {items.map((item) => (
        <HistoryItem
          key={item.key}
          item={item}
          {...rest}
          isLate={item.kind === 'said' && late.has(item.id)}
          goal={item === found ? goal : undefined}
        />
      ))}
      <SoughtLine
        goal={goal}
        isShown={found !== undefined}
        typed={sought.typed}
        drop={sought.drop}
      />
    </>
  );
};

// What is in the log. It is left alone while the operator types or the agent writes, and the
// browser does not draw what is out of sight (`.item` in `styles/chat.css`), so a chat of thousands
// stays quick.
export const ChatHistory = memo(All);
