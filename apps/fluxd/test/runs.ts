import type { Agent } from '../src/agent/agent.ts';
import type { BoxOptions } from '../src/start-box.ts';

// What a box is started with to have this agent, under the name `claude`.
export const runs = (agent: Agent): Pick<BoxOptions, 'runs'> => ({
  runs: {
    agents: new Map([['claude', { agent, ownModel: 'large' }]]),
    signIn: () => ({ env: {}, agreed: { beside: [] } }),
  },
});
