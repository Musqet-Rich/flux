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
  // In a team, one that is done or asks waits for its manager and not for the operator.
  isForManager?: boolean;
}

// Colour only repeats what the words beside it say, so a screen reader passes over it.
export const StandingDot = ({ standing, isForManager = false }: Props): ReactElement => (
  <i
    className={`dot ${isForManager && ['finished', 'needs_you'].includes(standing) ? 'off' : looks[standing]}`}
    aria-hidden="true"
  />
);
