import type { AgentTools } from '../agent/agent.ts';
import { fluxTools } from './flux-tools.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { writeEntries } from './write-entries.ts';

// The tools of Flux, for one process of the agent of a session. `mayAsk`: whether a turn runs that is
// to go on. What it writes would else count for nothing, or come as a surprise.
export const toolCalls = (
  parts: SessionParts,
  log: SessionLog,
  mayAsk: () => boolean,
): AgentTools => ({
  list: fluxTools.list,
  call: async (name, input) => {
    if (!mayAsk() || log.isDeleted() || !log.isCurrent()) {
      return { text: 'Not now: your turn is being ended.', failed: true };
    }
    try {
      const { box } = parts;
      const place = {
        box,
        log,
        write: (drafts: Parameters<typeof writeEntries>[1]) => {
          writeEntries(parts, drafts);
        },
      };
      return await fluxTools.call(place, name, input);
    } catch (error) {
      parts.trouble(error);
      return { text: 'Flux could not write this down, so nothing was done.', failed: true };
    }
  },
});
