import { teamRole } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useState } from 'react';

import { useTeam } from '../hooks/useTeam.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { TeamNow } from '../list/team-now.ts';
import { titleText } from '../list/title-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { DirectorAsked } from './DirectorAsked.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'places'>;
  found: FoundSession;
}

const words = (
  own: string,
  isDirector: boolean,
  { director }: TeamNow,
): Record<'title' | 'about' | 'action', string> =>
  isDirector
    ? {
        title: 'Have no Director?',
        about: `“${own}” becomes an ordinary session. The Leads work on and wait for a new Director, and until then no Lead can be opened.`,
        action: 'Have no Director',
      }
    : {
        title: `Make “${own}” the Director?`,
        about: `“${titleText(director?.title ?? '')}” becomes an ordinary session, and the Leads report to the new one.`,
        action: 'Make it the Director',
      };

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
  const text = words(titleText(row.title), isDirector, team);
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
