import type { ReactElement } from 'react';
import { useState } from 'react';

import { useTeam } from '../hooks/useTeam.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ChooseDirector } from './ChooseDirector.tsx';

interface Props {
  parts: AppParts;
  found: FoundSession;
}

// In place of what puts a session away: why the Director cannot be, and what can be done about that.
export const DirectorStays = ({ parts, found: { row } }: Props): ReactElement | null => {
  const { director } = useTeam(parts);
  const [isChoosing, setIsChoosing] = useState(false);
  if (director?.session !== row.session) return null;
  return (
    <div className="stack" data-row tabIndex={-1}>
      <p className="small muted">
        The Director cannot be settled, snoozed or deleted. Choose another one first, or have none.
      </p>
      <div className="acts">
        <button
          type="button"
          className="btn"
          onClick={() => {
            setIsChoosing(true);
          }}
        >
          Choose another…
        </button>
      </div>
      {isChoosing ? (
        <ChooseDirector
          {...{ parts }}
          close={() => {
            setIsChoosing(false);
          }}
        />
      ) : null}
    </div>
  );
};
