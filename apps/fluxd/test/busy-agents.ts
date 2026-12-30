import type { Agent, AgentStart } from '../src/agent/agent.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import type { CommandParts } from '../src/commands/may-do.ts';
import { byText } from './by-text.ts';
import { named } from './named.ts';
import { never, say } from './running-agent.ts';
import { watchedAgent } from './watched-agent.ts';

export interface BusyAgents {
  readonly claude: Agent;
  readonly agents: CommandParts['agents'];
  // What each was started with.
  readonly starts: AgentStart[];
}

// Both kinds of agent. At the message "go" one begins a turn that never ends.
export const busyAgents = (): BusyAgents => {
  const steps = byText({ go: [say('I begin.'), { do: 'wait', until: never }] });
  const { watched, starts } = watchedAgent(scriptedAgent(steps));
  const agent = named(watched);
  const here = { agent, ownModel: 'large' };
  const features = { ...agent.features, isSilentOnRequests: true };
  return {
    claude: watched,
    agents: new Map([
      ['claude', here],
      ['pi', { ...here, agent: { ...agent, features } }],
    ]),
    starts,
  };
};
