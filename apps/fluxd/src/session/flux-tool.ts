import type { CommandName, TeamRole } from '@flux/protocol';

import type { AgentTool, ToolAnswer } from '../agent/agent.ts';
import type { GivenFile } from '../files/copy-in.ts';
import type { Draft, LogStore } from '../log/log-store.ts';
import type { Came, Order } from './give-orders.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import type { SaidOfTurn } from './turn-report.ts';

// What an agent has heard in a turn by its own tools, by the ids: the reports that it read, and the orders
// of it that came to nothing. They count as given to it once the turn has finished.
export interface ToldInTurn {
  readonly reports: Set<string>;
  readonly orders: Set<string>;
}

// What a tool can see and do of the session whose agent calls it. A turn of that session runs, and
// this box is its owner.
export interface ToolPlace {
  readonly box: string;
  readonly log: SessionLog;
  // Of all sessions. To be read only.
  readonly store: LogStore;
  // What the agents of this box did.
  readonly details: Pick<SessionParts['details'], 'titlesOf'>;
  // The reports that its agent has read in this turn. What is added counts as given to it once the turn
  // has finished.
  readonly reportsRead: Set<string>;
  // Not the agent of the session itself, but one that it has started.
  readonly isSubagent: boolean;
  // Whether a worktree could be had of this now. Rejects with RepoError if not.
  readonly check: SessionParts['repos']['check'];
  readonly pullRequests: SessionParts['pullRequests'];
  readonly newId: () => string;
  // The names of the kinds of agent that this box knows.
  readonly agents: readonly string[];
  // Those of them that do not say which pull requests they opened.
  readonly silentOnRequests: readonly string[];
  // The repos that this box knows, looked for anew. `cut`: there may be more.
  readonly repos: SessionParts['repos']['list'];
  // Has things done as this session, each once for this call of the tool, by its name and its place among
  // those to the same session or box. Gives back the id of each command and what came of it, in their
  // order. No result: it is not done yet, `within` so many milliseconds, or a few seconds if that is left
  // out. Throws as `write` does, and then nothing was ordered.
  readonly orders: <K extends CommandName>(
    orders: readonly Order<K>[],
    within?: number,
  ) => Promise<Came[]>;
  // Has the file at this path, from the folder that the agent works in, in the shared one. Rejects with
  // RepoError and DiskFullError.
  readonly give: (path: string) => Promise<GivenFile>;
  // Throws if it cannot be written, or if the turn is being ended by now, and then the agent hears
  // that nothing was done.
  readonly write: (drafts: readonly Draft[]) => void;
  // Keeps this until the turn ends, in place of one from before. Gives back whether there was one.
  // Throws as `write` does.
  readonly report: (report: SaidOfTurn) => boolean;
}

export interface FluxTool extends Omit<AgentTool, 'about'> {
  // The roles whose agents are shown it. Left out: every session's. An agent is told of its tools when it
  // starts, so `use` looks at the role again.
  readonly roles?: readonly TeamRole[];
  // What the agent is told of it. For the path of the folder that all sessions share.
  readonly about: (sharedFolder: string) => string;
  // The sentence about it on the card of each role that has to know of it. Left out for the others, and for
  // a tool that needs no word beside `about`.
  readonly onCard?: Readonly<Partial<Record<Exclude<TeamRole, 'ordinary'>, string>>>;
  // Whether a manager leads its team with it, as by an order, and not only answers to its own manager.
  // The first one on its card takes the place of the sentence that it has none.
  readonly leads?: boolean;
  // What is wrong with the input it says in words that the agent can act on, without repeating the
  // input, as that can have a password in it.
  readonly use: (
    place: ToolPlace,
    input: Readonly<Record<string, unknown>>,
  ) => ToolAnswer | Promise<ToolAnswer>;
}
