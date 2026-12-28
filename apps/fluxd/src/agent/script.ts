import type { AgentMessage, ModelUsage } from './agent.ts';

// What the scripted agent does with the messages it reads. `until` is how a test holds it at a
// step without a sleep.
export type Script = (messages: readonly AgentMessage[]) => readonly Step[];

export type Step =
  | { readonly do: 'say'; readonly text: string }
  | { readonly do: 'wait'; readonly until: Promise<unknown> }
  // Unread messages are read when a tool ends, as with a real agent.
  | {
      readonly do: 'tool';
      readonly tool: string;
      readonly input?: unknown;
      readonly output: string;
      readonly until?: Promise<unknown>;
      // Asks for permission first, if the session was started with `ask`.
      readonly ask?: boolean;
    }
  // Work that outlives the turn. When it ends, the agent opens a turn of its own with `reply`.
  | {
      readonly do: 'background';
      readonly id: string;
      readonly until: Promise<unknown>;
      readonly reply: readonly Step[];
    }
  | { readonly do: 'use'; readonly usage: ModelUsage }
  | { readonly do: 'compact'; readonly before: number; readonly after: number }
  | { readonly do: 'fail'; readonly reason: string }
  | { readonly do: 'run-out'; readonly resetsAt?: number }
  | { readonly do: 'crash' };
