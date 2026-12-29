import type { Agent } from '../src/agent/agent.ts';
import type { BoxOptions } from '../src/start-box.ts';
import { hereWith } from './here-with.ts';

// What a box is started with to have this agent, under the name `claude`.
export const runs = (agent: Agent): Required<Pick<BoxOptions, 'runs'>> => ({
  runs: () => Promise.resolve(hereWith(agent)),
});
