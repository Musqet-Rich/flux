import { AgentGoneError } from '../src/agent/agent-gone-error.ts';
import type { Agent } from '../src/agent/agent.ts';
import type { Random } from '../src/log/test/random.ts';
import { rounds } from './rounds.ts';

// It takes a while to start, and one time in six it does not.
export const oddStart = (agent: Agent, dice: Random, isCalm: () => boolean): Agent => ({
  ...agent,
  start: async (options) => {
    await rounds(dice.below(8));
    if (!isCalm() && dice.below(6) === 0) throw new AgentGoneError();
    return agent.start(options);
  },
});
