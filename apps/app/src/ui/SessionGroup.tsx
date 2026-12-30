import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import type { InboxItem } from '../list/inbox.ts';
import type { DropMark } from '../page/drop-mark.ts';
import { GroupTitle } from './GroupTitle.tsx';
import type { ListActions } from './SessionItem.tsx';
import { SessionItem } from './SessionItem.tsx';

interface Props {
  title: string;
  items: readonly InboxItem[];
  // Said beside the title.
  count: number;
  now: number;
  current: string | undefined;
  director: string | undefined;
  actions: ListActions;
  mark?: DropMark | null | undefined;
  isHot?: boolean;
  // Closed until asked for, or until the session that is open is in it.
  isFolded?: boolean;
  // Said when there are none.
  empty?: string;
}

// A part of the list with its title and how many are in it.
export const SessionGroup = (props: Props): ReactElement => {
  const { title, items, count, now, current, director, actions, mark } = props;
  const { isHot = false, isFolded = false, empty } = props;
  const id = useId();
  const [chosen, setChosen] = useState<boolean>();
  const isOpen = !isFolded || (chosen ?? items.some(({ row }) => row.session === current));
  return (
    <section aria-labelledby={id}>
      <GroupTitle
        {...{ id, title, count, isHot }}
        fold={
          isFolded
            ? {
                isOpen,
                toggle: () => {
                  setChosen(!isOpen);
                },
              }
            : undefined
        }
      />
      {isOpen && items.length > 0 ? (
        <ul>
          {items.map((item) => (
            <SessionItem
              key={item.row.session}
              {...{ item, now, current, director, actions, mark }}
            />
          ))}
        </ul>
      ) : null}
      {items.length === 0 && empty !== undefined ? <p className="empty">{empty}</p> : null}
    </section>
  );
};
