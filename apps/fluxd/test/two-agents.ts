import type { Agent } from '../src/agent/agent.ts';
import { named } from './named.ts';
import { signIns } from './sign-ins.ts';
import type { BoxOptions } from './start-box.ts';

// The same agent under two names. That named `pi` uses an account of its own.
export const twoAgents = (agent: Agent): NonNullable<BoxOptions['agents']> => {
  const own = { ...agent, signIn: () => Promise.resolve(signIns.itsOwn) };
  return new Map([
    ['claude', { agent: named(agent), ownModel: 'large' }],
    ['pi', { agent: named(own), ownModel: 'large' }],
  ]);
};
