import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import type { InboxItem } from '../list/inbox.ts';
import { Icon } from './Icon.tsx';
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
  isHot?: boolean;
  // Closed until asked for, or until the session that is open is in it.
  isFolded?: boolean;
  // Said when there are none.
  empty?: string;
}

// A part of the list with its title and how many are in it.
export const SessionGroup = (props: Props): ReactElement => {
  const { title, items, count, now, current, director, actions } = props;
  const { isHot = false, isFolded = false, empty } = props;
  const id = useId();
  const [chosen, setChosen] = useState<boolean>();
  const isOpen = !isFolded || (chosen ?? items.some(({ row }) => row.session === current));
  const heading = (
    <>
      {title} <span>{count}</span>
    </>
  );
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className={`gh${isHot ? ' hot' : ''}`} tabIndex={-1}>
        {isFolded ? (
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => {
              setChosen(!isOpen);
            }}
          >
            <Icon name="chevron" />
            {heading}
          </button>
        ) : (
          heading
        )}
      </h2>
      {isOpen && items.length > 0 ? (
        <ul>
          {items.map((item) => (
            <SessionItem key={item.row.session} {...{ item, now, current, director, actions }} />
          ))}
        </ul>
      ) : null}
      {items.length === 0 && empty !== undefined ? <p className="empty">{empty}</p> : null}
    </section>
  );
};
