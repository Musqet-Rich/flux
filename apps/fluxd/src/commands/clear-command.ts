import { agentHistory } from '../session/agent-history.ts';
import { clearEntries } from '../session/clear-entries.ts';
import type { SessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { SessionRunner } from '../session/session-runner.ts';
import type { Outcome } from './outcome.ts';

// "Clear the context": from the next turn on the agent has another history, and what waits runs in that
// one. All of it is written in one go, so whatever happens it has either the old one or the new one.
// Nothing that runs may still be at work in the old one.
export const clearCommand = (
  log: SessionLog,
  runner: Pick<SessionRunner, 'isResting'> | undefined,
  parts: Pick<SessionParts, 'log' | 'notes' | 'newId'>,
): Outcome => {
  const state = log.state();
  const last = agentHistory.lastTurn(state);
  const isAtWork = state?.doing !== 'none' || (state.background ?? []).length > 0;
  if (!last || isAtWork || runner?.isResting() !== true) return { refused: 'not_possible' };
  return {
    entries: clearEntries(parts, log, { id: parts.newId(), after: last.id }),
    session: log.session,
  };
};
