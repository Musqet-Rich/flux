import type { Agent } from '../src/agent/agent.ts';
import type { BoxOptions } from '../src/start-box.ts';
import { named } from './named.ts';

// What a box is started with to have this agent, under the name `claude`.
export const runs = (agent: Agent): Required<Pick<BoxOptions, 'runs'>> => ({
  runs: {
    agents: new Map([['claude', { agent: named(agent), ownModel: 'large' }]]),
    signIn: () => ({ env: {} }),
    endLeftovers: () => Promise.resolve(),
  },
});
