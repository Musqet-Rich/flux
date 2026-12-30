import type { Agent } from '../src/agent/agent.ts';
import type { BoxSessionsOptions } from '../src/box-sessions.ts';
import { named } from './named.ts';

// What the sessions of a box are given to have this agent, under the name `claude`.
export const hereWith = (
  agent: Agent,
): Pick<BoxSessionsOptions, 'agents' | 'signIn' | 'endLeftovers' | 'eraseHistory'> => ({
  agents: new Map([['claude', { agent: named(agent), ownModel: 'large' }]]),
  signIn: () => ({ env: {} }),
  endLeftovers: () => Promise.resolve(),
  eraseHistory: () => Promise.resolve(),
});
