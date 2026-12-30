import type { CommandArgs } from '@flux/protocol';

import { afterTurn } from '../session/after-turn.ts';
import { agentHistory } from '../session/agent-history.ts';
import type { SessionLog } from '../session/session-log.ts';
import type { Outcome } from './outcome.ts';
import { waitsForNothing } from './waits-for-nothing.ts';

// "Compact now" waits for the end of the turn that runs, and as long as it waits it can be taken back.
// Asked for twice it is done once, with the last words on what to keep.
export const compactCommand = (
  log: SessionLog,
  { wanted, keep = null }: CommandArgs['session.compact'],
): Outcome => {
  const state = log.state();
  const waits = state?.afterTurn?.compact ?? null;
  if (!wanted) {
    if (waits === null) return { refused: 'not_possible' };
    return {
      entries: [
        log.change({ afterTurn: afterTurn(state, { compact: null }) }),
        ...(log.queue().length === 0 ? waitsForNothing(log) : []),
      ],
    };
  }
  // Nothing was said yet, or it is at it.
  if (!agentHistory.lastTurn(state) || state?.doing === 'compact')
    return { refused: 'not_possible' };
  const compact = { keep: keep ?? waits?.keep ?? null };
  return {
    entries: [log.change({ afterTurn: afterTurn(state, { compact }) })],
    session: log.session,
  };
};
