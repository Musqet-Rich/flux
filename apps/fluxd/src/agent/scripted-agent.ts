import { randomUUID } from 'node:crypto';

import type { Agent, AgentFeatures } from './agent.ts';
import { NoHistoryError } from './no-history-error.ts';
import type { Script } from './script.ts';
import { ScriptedSession } from './scripted-session.ts';

// An agent that follows a script, for tests of everything above the agent layer. It keeps the
// promises of agent.ts in memory, histories included, so a crash and a resume can be tested.
export const scriptedAgent = (script: Script, features: Partial<AgentFeatures> = {}): Agent => {
  const all: AgentFeatures = { steer: true, compact: true, permissionQuestions: true, ...features };
  const histories = new Map<string, Set<string>>();
  return {
    features: all,
    start: (options) => {
      const id = options.resume ?? randomUUID();
      const known = histories.get(id);
      if (options.resume !== undefined && known === undefined) {
        return Promise.reject(new NoHistoryError(id));
      }
      const read = known ?? new Set<string>();
      histories.set(id, read);
      return Promise.resolve(new ScriptedSession({ id, script, read, features: all, options }));
    },
    history: ({ session }) => {
      const read = histories.get(session);
      return Promise.resolve(read && { read: new Set(read) });
    },
  };
};
