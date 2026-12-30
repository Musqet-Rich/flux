import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import type { DeletedSession } from '../list/deleted-sessions.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { GroupTitle } from './GroupTitle.tsx';

interface Props {
  deleted: readonly DeletedSession[];
  restore: InboxPlaces['restore'];
}

// What was deleted and can still be brought back, folded until asked for.
export const DeletedGroup = ({ deleted, restore }: Props): ReactElement => {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const toggle = (): void => {
    setIsOpen(!isOpen);
  };
  return (
    <section aria-labelledby={id}>
      <GroupTitle
        id={id}
        title="Recently deleted"
        count={deleted.length}
        fold={{ isOpen, toggle }}
      />
      {isOpen ? (
        <ul>
          {deleted.map(({ row, left }) => {
            const title = row.title.trim() === '' ? 'No title' : row.title;
            return (
              <li key={row.session} className="row dim">
                <div className="main" tabIndex={-1}>
                  <span className="t">
                    <b className="ell grow" dir="auto">
                      {title}
                    </b>
                  </span>
                  <span className="s">{left}</span>
                </div>
                <button
                  type="button"
                  className="btn"
                  aria-label={`Bring back ${title}`}
                  onClick={() => {
                    restore(row);
                  }}
                >
                  Bring back
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
};
