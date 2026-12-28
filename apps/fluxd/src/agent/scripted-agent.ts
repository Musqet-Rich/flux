import { randomUUID } from 'node:crypto';

import type { Agent, AgentFeatures } from './agent.ts';
import { NoHistoryError } from './no-history-error.ts';
import type { Script, ScriptedOptions } from './script.ts';
import { ScriptedSession } from './scripted-session.ts';
import { SessionRunningError } from './session-running-error.ts';

// An agent that follows a script, for tests of everything above the agent layer. It keeps the
// promises of agent.ts in memory, histories included, so a crash and a resume can be tested.
export const scriptedAgent = (script: Script, options: ScriptedOptions = {}): Agent => {
  const features: AgentFeatures = {
    steer: true,
    compact: true,
    permissionQuestions: true,
    ...options.features,
  };
  const histories = new Map<string, Set<string>>();
  const running = new Set<string>();
  return {
    features,
    signIn: () => Promise.resolve(options.signIn?.() ?? { pays: 'subscription', others: [] }),
    start: (start) => {
      const id = start.resume ?? randomUUID();
      if (running.has(id)) return Promise.reject(new SessionRunningError(id));
      const known = histories.get(id);
      if (start.resume !== undefined && known === undefined) {
        return Promise.reject(new NoHistoryError(id));
      }
      const read = known ?? new Set<string>();
      histories.set(id, read);
      running.add(id);
      const gone = (): void => {
        running.delete(id);
      };
      return Promise.resolve(
        new ScriptedSession({ id, script, read, features, start, gone, stop: options.stop }),
      );
    },
    history: ({ session }) => {
      const read = histories.get(session);
      return Promise.resolve(read && { read: new Set(read) });
    },
    renewHistory: () => Promise.resolve(),
  };
};
