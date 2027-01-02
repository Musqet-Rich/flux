import type { Attachment, Reply, Report, SentFile } from '@flux/protocol';

export interface Words {
  text: string;
  // The detail with all of it, if `text` was cut.
  whole?: string | undefined;
}

// Who did something: the operator, or the id of a session.
export type Doer = 'operator' | { session: string };

// A report that a message to a manager names.
export interface NamedReport {
  id: string;
  // The one that reported.
  session: string;
  report: Report;
  // It stands for all the earlier ones of that session as well.
  isUpTo: boolean;
}

// What a message to a manager brings with it.
export interface Brings {
  reports: readonly NamedReport[];
  // How many more it names that this app does not hold.
  lacking: number;
  // How many orders came to nothing.
  orders: number;
  // How many Leads get nothing of what waits for them.
  stuck: number;
}

// `work`: about the work that the agent was at, from before Flux said which.
export type FluxWhat = 'carry_on' | 'worktree' | 'pull_request' | 'update' | 'work';

interface Given {
  // The id of the message.
  id: string;
  words: Words;
  files: readonly Attachment[];
  // The agent went, and may not have read it.
  isUnsure: boolean;
}

// The tools that a turn used, for whoever wants to see what they did.
export interface UsedTools {
  turn: string;
  // The one that ran it, and may still have that.
  box: string;
  // As the end of the turn says.
  count: number;
}

// One thing in a chat. `key` is the same for as long as the entry is held.
export type ChatItem = { key: string } & (
  | (Given & {
      kind: 'said';
      // `flux`: it is not known what of Flux's it is.
      from: Doer | 'flux';
      // As far as its box says. Missing if there is nothing to say of it.
      stands: 'given' | 'read' | undefined;
      // The earlier message that it answers.
      reply: Reply | undefined;
      // The agent was only to know of it.
      isToKnow: boolean;
      // Missing if there is nothing.
      brings: Brings | undefined;
    })
  // `isAtRest`: nothing new, but members of its team are at rest.
  | (Given & { kind: 'wake'; brings: Brings; isAtRest: boolean })
  | (Given & { kind: 'flux'; what: FluxWhat })
  | { kind: 'answer'; words: Words }
  // What the session told its manager. `isSaid`: its words stand right above, as the agent's answer.
  | { kind: 'report'; report: Report; isSaid: boolean }
  // Somebody stopped a turn. `startedBy`: who had it go on, if no message says so. `more`: what else came
  // of the turn.
  | {
      kind: 'stopped';
      by: Doer;
      startedBy: Doer | undefined;
      more: string | undefined;
      used: UsedTools | undefined;
    }
  // A file that the agent gave the person.
  // `box`: the one that has it.
  | { kind: 'sent'; file: SentFile; box: string }
  // A line of Flux's own. `bad`: something went wrong. `used`: if it is about a turn that used tools.
  | { kind: 'line'; text: string; isBad: boolean; used?: UsedTools | undefined }
);
