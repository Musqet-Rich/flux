import type { AgentFeatures, AgentOffers, AgentStart } from './agent.ts';
import type { Script, ScriptedOptions } from './script.ts';

export interface ScriptedParts {
  readonly id: string;
  readonly script: Script;
  // Shared with the agent, so it outlives this process.
  readonly read: Set<string>;
  readonly features: AgentFeatures;
  readonly offers: AgentOffers;
  readonly start: AgentStart;
  readonly stop: ScriptedOptions['stop'];
  // Called once, when the process is gone.
  readonly gone: () => void;
}
