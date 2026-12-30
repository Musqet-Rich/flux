import type { Agent } from './agent/agent.ts';
import { AgentUnusableError } from './agent/agent-unusable-error.ts';

export interface UnusableAgents {
  has: (id: string) => boolean;
  // The same agent, which is listened to.
  listen: (id: string, agent: Agent) => Agent;
}

// The agents of this box that were found not to do what Flux needs, until they do again. Which version
// of one is there nobody knows then, as it was most likely updated.
export const unusableAgents = (changed: () => void): UnusableAgents => {
  const unusable = new Set<string>();
  let isOver = false;
  const found = (id: string, isUsable: boolean): void => {
    // What is given up at fluxd's end says nothing of the agent.
    if (isOver || unusable.has(id) !== isUsable) return;
    if (isUsable) unusable.delete(id);
    else unusable.add(id);
    changed();
  };
  return {
    has: (id) => unusable.has(id),
    listen: (id, agent) => ({
      ...agent,
      close: () => {
        isOver = true;
        agent.close();
      },
      check: async (env) => {
        const check = await agent.check(env);
        found(id, check.usable);
        return check;
      },
      signIn: async (place) => {
        try {
          const answer = await agent.signIn(place);
          found(id, true);
          return answer;
        } catch (error) {
          if (error instanceof AgentUnusableError) found(id, false);
          throw error;
        }
      },
    }),
  };
};
