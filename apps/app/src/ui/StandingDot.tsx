import type { ReactElement } from 'react';

import type { Standing } from '../list/standing.ts';

const looks: Readonly<Record<Standing, string>> = {
  needs_you: 'hot',
  finished: 'ok',
  starting: 'run',
  working: 'run',
  moving: 'run',
  waiting: 'busy',
  snoozed: 'off',
  settled: 'off',
};

interface Props {
  standing: Standing;
  // In a team, one that is done waits for its manager and not for the operator.
  isMember?: boolean;
}

// Colour only repeats what the words beside it say, so a screen reader passes over it.
export const StandingDot = ({ standing, isMember = false }: Props): ReactElement => (
  <i
    className={`dot ${isMember && standing === 'finished' ? 'off' : looks[standing]}`}
    aria-hidden="true"
  />
);
