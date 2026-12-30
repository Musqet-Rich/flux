import type { SessionState } from '@flux/protocol';

import type { SessionLog } from './session-log.ts';
import { sessionNames } from './session-names.ts';

type Known = Pick<SessionState, 'turn' | 'history'> | undefined;

// Which history the agent of a session goes by. Clearing its context gives it a new one, and the id of
// each stands in the log for good, in its note: so all can be found when the session is erased
// (1-log, 3.7).
export const agentHistory = {
  idOf: (log: Pick<SessionLog, 'session' | 'state'>): string =>
    log.state()?.history?.id ?? sessionNames.forAgent(log.session),
  // The last turn that is in the one it has now. Nothing if none is.
  lastTurn: (state: Known): SessionState['turn'] => {
    const turn = state?.turn ?? undefined;
    return turn?.id === state?.history?.after ? undefined : turn;
  },
};
