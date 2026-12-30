import type { AgentTool, ToolAnswer } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from './session-log.ts';

// What a tool can see and do of the session whose agent calls it. A turn of that session runs, and
// this box is its owner.
export interface ToolPlace {
  readonly box: string;
  readonly log: SessionLog;
  // Throws if it cannot be written, and then the agent hears that nothing was done.
  readonly write: (drafts: readonly Draft[]) => void;
}

export interface FluxTool extends AgentTool {
  // What is wrong with the input it says in words that the agent can act on, without repeating the
  // input, as that can have a password in it.
  readonly use: (
    place: ToolPlace,
    input: Readonly<Record<string, unknown>>,
  ) => ToolAnswer | Promise<ToolAnswer>;
}
