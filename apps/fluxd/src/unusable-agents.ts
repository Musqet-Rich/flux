import type { OfferedAgent } from '@flux/protocol';

import type { Agent } from './agent/agent.ts';
import { AgentUnusableError } from './agent/agent-unusable-error.ts';
import { NoSignInAnswerError } from './agent/no-sign-in-answer-error.ts';

export interface UnusableAgents {
  // Why it cannot be used, for the person. Nothing if it can.
  why: (id: string) => string | undefined;
  // The same agent, which is listened to.
  listen: (id: string, agent: Agent) => Agent;
}

// As many characters as the log takes.
const longest = 2000;

// The agents of this box that were found not to do what Flux needs, until they do again. Which version
// of one is there nobody knows then, as it was most likely updated.
// `known`: what this box said last, which holds until they are looked at again.
export const unusableAgents = (
  known: readonly OfferedAgent[],
  changed: () => void,
): UnusableAgents => {
  const unusable = new Map<string, string>();
  for (const { id, trouble } of known) if (typeof trouble === 'string') unusable.set(id, trouble);
  let isOver = false;
  // `trouble`: nothing if it can be used.
  const found = (id: string, trouble?: string): void => {
    // What is given up at fluxd's end says nothing of the agent.
    const why = trouble?.slice(0, longest);
    if (isOver || unusable.get(id) === why) return;
    if (why === undefined) unusable.delete(id);
    else unusable.set(id, why);
    changed();
  };
  return {
    why: (id) => unusable.get(id),
    listen: (id, agent) => ({
      ...agent,
      close: () => {
        isOver = true;
        agent.close();
      },
      check: async (env) => {
        const check = await agent.check(env);
        found(id, check.usable ? undefined : check.reason);
        return check;
      },
      signIn: async (place) => {
        try {
          const answer = await agent.signIn(place);
          found(id);
          return answer;
        } catch (error) {
          if (error instanceof AgentUnusableError) found(id, error.message);
          // It is asked only once it was found in order.
          if (error instanceof NoSignInAnswerError) found(id);
          throw error;
        }
      },
    }),
  };
};
