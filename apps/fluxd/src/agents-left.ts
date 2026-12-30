import { claudeHistory } from './agent/claude/claude-history.ts';
import { erasePi } from './agent/pi/erase-pi.ts';
import type { BoxSessionsOptions } from './box-sessions.ts';
import { piFolder } from './pi-folder.ts';
import { leftovers } from './session/leftovers.ts';

// Ends and deletes what the agents have left on this box, also those that are not installed any more.
// So all of them are asked, whichever one the session has.
export const agentsLeft = (
  folder: string,
  env: Readonly<Record<string, string>>,
): Pick<BoxSessionsOptions, 'endLeftovers' | 'eraseHistory'> => ({
  endLeftovers: (session) => leftovers.end(session),
  eraseHistory: async (session, mayGo) => {
    try {
      await claudeHistory.erase({ session, env }, mayGo);
    } finally {
      erasePi(piFolder(folder), session, mayGo);
    }
  },
});
