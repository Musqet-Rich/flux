import type { ReactElement } from 'react';
import { useState } from 'react';

import type { FoundSession } from '../list/find-session.ts';
import { menuChoices } from '../list/menu-choices.ts';
import type { AppParts } from '../page/app-parts.ts';
import { DeleteAsked } from './DeleteAsked.tsx';

interface Props {
  parts: Pick<AppParts, 'places'>;
  found: FoundSession;
  // The session no longer has to stay where it was in the list.
  released: () => void;
}

const away = ['Bring back to inbox'];
const here = ['Settle', 'Snooze until tomorrow'];

// Out of the inbox or back to it, and deleted: of what the menu in the list offers, what is wanted most.
export const PutAway = ({ parts: { places }, found, released }: Props): ReactElement | null => {
  const [isAsked, setIsAsked] = useState(false);
  if (!found.canPutAway) return null;
  const { row, standing } = found;
  return (
    <div className="acts" data-row tabIndex={-1}>
      {(standing === 'settled' || standing === 'snoozed' ? away : here).map((name) => (
        <button
          key={name}
          type="button"
          className="btn"
          onClick={() => {
            const all = menuChoices(found, places, Date.now());
            all.find(({ label }) => label === name)?.choose();
            released();
          }}
        >
          {name}
        </button>
      ))}
      <button
        type="button"
        className="btn"
        onClick={() => {
          if (!places.askTeam('delete', row)) setIsAsked(true);
        }}
      >
        Delete…
      </button>
      {isAsked ? (
        <DeleteAsked
          title={row.title}
          remove={() => {
            places.remove(row);
          }}
          close={() => {
            setIsAsked(false);
          }}
        />
      ) : null}
    </div>
  );
};
