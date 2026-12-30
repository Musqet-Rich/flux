import { claudeHistory } from './agent/claude/claude-history.ts';
import type { BoxSessionsOptions } from './box-sessions.ts';
import { leftovers } from './session/leftovers.ts';

// Ends and deletes what Claude has left on this box, also if it is not installed any more.
export const claudeLeft = (
  env: Readonly<Record<string, string>>,
): Pick<BoxSessionsOptions, 'endLeftovers' | 'eraseHistory'> => ({
  endLeftovers: (session) => leftovers.end(session),
  eraseHistory: (session, mayGo) => claudeHistory.erase({ session, env }, mayGo),
});
