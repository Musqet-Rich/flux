import { teamRole } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useState } from 'react';

import { useTeam } from '../hooks/useTeam.ts';
import { directorWords } from '../list/director-words.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { DirectorAsked } from './DirectorAsked.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'places'>;
  found: FoundSession;
}

// Makes a session the Director that reports to nobody, or has none any more. What becomes of the
// one there is, is said first.
export const DirectorChoice = ({ parts, found: { row } }: Props): ReactElement | null => {
  const team = useTeam(parts);
  // Which of the two it was asked about.
  const [asked, setAsked] = useState<'make' | 'leave'>();
  const { director, stamp, isKnown } = team;
  const mayBe = typeof row.reportsTo !== 'string' && teamRole.mayHold(row.agent, 'director');
  const isDirector = director?.session === row.session;
  const kind = isDirector ? 'leave' : 'make';
  // Somebody else has changed it meanwhile, and the answer would do something else than was asked.
  if (asked !== undefined && (director === undefined || asked !== kind)) setAsked(undefined);
  if (!isKnown || !mayBe) return null;
  const text = directorWords(isDirector ? undefined : row, director);
  const act = (): void => {
    parts.places.direct(isDirector ? null : row.session, stamp);
  };
  return (
    <div className="acts" data-row tabIndex={-1}>
      <button
        type="button"
        className="btn"
        onClick={() => {
          if (director === undefined) act();
          else setAsked(kind);
        }}
      >
        {`${text.action}${director === undefined ? '' : '…'}`}
      </button>
      {asked === kind && director !== undefined ? (
        <DirectorAsked
          {...{ ...text, act }}
          close={() => {
            setAsked(undefined);
          }}
        />
      ) : null}
    </div>
  );
};
