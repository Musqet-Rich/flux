import type {
  AgentCheck,
  AgentFeatures,
  AgentMessage,
  AgentOffers,
  BackgroundWork,
  ModelUsage,
  SignInFound,
  TurnEnd,
} from './agent.ts';

export interface ScriptedOptions {
  readonly features?: Partial<AgentFeatures>;
  readonly check?: AgentCheck;
  // What its sessions list. Left out, they do not say.
  readonly offers?: AgentOffers;
  readonly signIn?: () => SignInFound | 'no answer';
  // What a compaction that was asked for comes to: the size it leaves, or why it failed. Left out, a
  // tenth is left, at once.
  readonly compact?: (before: number, keep: string) => Promise<number | string>;
  // The largest size at which it can compact by itself. Left out, or nothing, it does not say.
  readonly compactsAtMost?: () => number | undefined;
  // What it does when it is asked for something as its turn is about to end. Left out, it has no way to
  // be asked.
  readonly whenAsked?: (words: string) => readonly Step[];
  // How long the agent takes over each stop, and what comes of it. `killed`: it did not stop, and
  // its process had to be ended. Left out, every stop works at once.
  readonly stop?: () => Promise<'stopped' | 'killed'>;
}

// What the scripted agent does with the messages it reads. `until` is how a test holds it at a
// step without a sleep; one that rejects ends the turn as failed.
export type Script = (messages: readonly AgentMessage[]) => readonly Step[];

export type Step =
  | { readonly do: 'say'; readonly text: string }
  | { readonly do: 'wait'; readonly until: Promise<unknown> }
  // From here on this model gives the answers of the turn.
  | { readonly do: 'answer-as'; readonly model: string }
  // Unread messages are read when a tool ends, as with a real agent.
  | {
      readonly do: 'tool';
      readonly tool: string;
      readonly input?: unknown;
      readonly output: string;
      readonly until?: Promise<unknown>;
      // Asks for permission first, if the session was started with `ask`.
      readonly ask?: boolean;
      // The files it changed.
      readonly files?: readonly string[];
    }
  // One of the tools that Flux gave it. It ends as `tool` does.
  | { readonly do: 'call'; readonly tool: string; readonly input?: unknown }
  // Work that outlives the turn. When it ends, the agent opens a turn of its own with `reply`.
  | {
      readonly do: 'background';
      readonly id: string;
      readonly sort?: BackgroundWork['sort'];
      readonly until: Promise<unknown>;
      readonly reply: readonly Step[];
    }
  | { readonly do: 'use'; readonly usage: ModelUsage; readonly fast?: boolean }
  | { readonly do: 'publish'; readonly address: string; readonly again?: boolean }
  | { readonly do: 'compact'; readonly before: number; readonly after: number }
  | { readonly do: 'end-turn'; readonly as: TurnEnd }
  // `unsaved`: before the history had what was read in this turn, though `read` was given for it.
  // A real agent has such a moment in every turn, right at its start.
  | { readonly do: 'crash'; readonly unsaved?: boolean };
