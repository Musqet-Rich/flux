import type { AgentTool, ToolAnswer } from '../agent/agent.ts';
import type { TakenFile } from '../files/take-file.ts';
import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';

// What a tool can see and do of the session whose agent calls it. A turn of that session runs, and
// this box is its owner.
export interface ToolPlace {
  readonly box: string;
  readonly log: SessionLog;
  // Not the agent of the session itself, but one that it has started.
  readonly isSubagent: boolean;
  // Whether a worktree could be had of this now. Rejects with RepoError if not.
  readonly check: SessionParts['repos']['check'];
  // The file at this path, read from the folder that the agent works in. Rejects with RepoError.
  readonly take: (path: string) => Promise<TakenFile>;
  // Keeps it for the person under a new id, which comes back, and gives up one that was kept.
  readonly keep: (bytes: Buffer) => Promise<string>;
  readonly drop: SessionParts['attachments']['drop'];
  // Throws if it cannot be written, or if the turn is being ended by now, and then the agent hears
  // that nothing was done.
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
