// What fluxd needs from an agent, and nothing about which agent it is. The session runner sees
// only this file. An agent that cannot do something says so in `features`.

export interface AgentFeatures {
  // A message sent during a turn can be read in that turn. Without it, it waits for the next one.
  readonly steer: boolean;
  readonly compact: boolean;
  readonly permissionQuestions: boolean;
}

export interface Agent {
  readonly features: AgentFeatures;
  // Resolves when the agent is ready for a message. No event comes before that.
  // With `resume` it reads the history first, so the old process must be gone by then.
  readonly start: (options: AgentStart) => Promise<AgentSession>;
  // What the agent itself has kept of a session, or undefined when it has nothing.
  readonly history: (place: HistoryPlace) => Promise<AgentHistory | undefined>;
}

export interface HistoryPlace {
  readonly session: string;
  // The folder that holds the agent's sign-in and histories. Left out, the agent's usual one.
  readonly accountFolder?: string;
}

export interface AgentHistory {
  // The ids of all messages the agent has read. A message only handed over is not in it.
  readonly read: ReadonlySet<string>;
}

export interface AgentStart {
  readonly folder: string;
  readonly accountFolder?: string;
  // The session to go on with. Left out, a new one begins.
  readonly resume?: string;
  readonly model: string;
  readonly effort?: string;
  // The context size at which the agent compacts by itself inside a long turn.
  readonly compactAt?: number;
  readonly permission: 'ask' | 'allow-all';
  // The whole environment of the process. Nothing is added from fluxd's own.
  readonly env: Readonly<Record<string, string>>;
  // Called in order, one event at a time.
  readonly onEvent: (event: AgentEvent) => void;
}

export interface AgentMessage {
  // Flux's own id for it. The same message always has the same id, also after a crash.
  readonly id: string;
  readonly text: string;
}

// Once the process is gone, `send` and `answer` throw AgentGoneError and the rest rejects with
// it. Only `end` still resolves.
export interface AgentSession {
  readonly id: string;
  // `repeat`: the agent has read this message or still holds it, and nothing was sent.
  readonly send: (message: AgentMessage) => 'given' | 'repeat';
  // True only when the agent says it dropped the message unread.
  readonly cancel: (messageId: string) => Promise<boolean>;
  // Drops every unread message, then ends the turn. Background work goes on. Resolves after
  // that turn's `turn-ended`, or after `exited` if the agent had to be killed for it. The agent
  // may then open a turn of its own, which takes a stop of its own.
  readonly stop: () => Promise<void>;
  readonly answer: (questionId: string, answer: PermissionAnswer) => void;
  readonly setModel: (model: string) => Promise<void>;
  readonly setEffort: (effort: string) => Promise<void>;
  // Only between turns. `keep` says in words what the summary must hold on to.
  readonly compact: (keep: string) => Promise<CompactResult>;
  readonly contextSize: () => Promise<ContextSize>;
  // What was used since the last `turn-ended` or the last call of this. For a turn about to be cut.
  readonly takeUsage: () => Promise<readonly ModelUsage[]>;
  readonly stopBackground: (workId: string) => Promise<void>;
  // Ends the process and all it started. An open turn gets no `turn-ended`, only `exited`.
  readonly end: () => Promise<void>;
}

export type PermissionAnswer =
  | { readonly allow: true }
  | { readonly allow: false; readonly reason: string };

export type CompactResult =
  | { readonly ok: true; readonly before: number; readonly after: number }
  | { readonly ok: false; readonly reason: string };

export interface ContextSize {
  readonly size: number;
  readonly window: number;
  // Left out when the agent will not compact by itself.
  readonly compactsAt?: number;
}

// A count the agent does not give is left out, never 0.
export interface ModelUsage {
  readonly model: string;
  readonly input?: number;
  readonly cacheRead?: number;
  readonly cacheWrite5m?: number;
  readonly cacheWrite1h?: number;
  readonly output?: number;
  readonly webSearches?: number;
  // The agent's own cost, in US dollars, and whether it had to guess the price.
  readonly cost?: number;
  readonly costIsGuess?: boolean;
}

export interface BackgroundWork {
  readonly id: string;
  readonly description: string;
}

export type AgentEvent =
  // `agent`: it opened the turn by itself, as when background work ended.
  | { readonly kind: 'turn-opened'; readonly by: 'message' | 'agent' }
  | {
      readonly kind: 'turn-ended';
      readonly how: 'finished' | 'stopped' | 'failed' | 'out';
      // The messages read in this turn. Empty for a turn of the agent's own.
      readonly answered: readonly string[];
      readonly usage: readonly ModelUsage[];
      // Only with `failed` and `out`.
      readonly reason?: string;
    }
  // `read` comes after the `turn-opened` of the turn it was read in.
  | {
      readonly kind: 'message';
      readonly id: string;
      readonly state: 'waiting' | 'read' | 'dropped';
    }
  | { readonly kind: 'model'; readonly model: string }
  // Live text. The finished piece follows as `text` and is the one to keep.
  | { readonly kind: 'text-part'; readonly text: string }
  // `within` is the id of the tool call whose subagent this belongs to.
  | { readonly kind: 'text'; readonly text: string; readonly within?: string }
  | {
      readonly kind: 'tool-started';
      readonly id: string;
      readonly tool: string;
      readonly input: unknown;
      readonly within?: string;
    }
  | {
      readonly kind: 'tool-ended';
      readonly id: string;
      readonly output: string;
      readonly failed: boolean;
      readonly within?: string;
    }
  | {
      readonly kind: 'permission-asked';
      readonly id: string;
      readonly tool: string;
      readonly input: unknown;
    }
  // Always the full list.
  | { readonly kind: 'background'; readonly work: readonly BackgroundWork[] }
  | { readonly kind: 'compacted'; readonly before: number; readonly after: number }
  // The account can do no more. `resetsAt` is in milliseconds since 1970, if the agent knows it.
  | { readonly kind: 'account-out'; readonly resetsAt?: number }
  // The last event. `ended`: fluxd asked for it. `died`: anything else.
  | { readonly kind: 'exited'; readonly how: 'ended' | 'died'; readonly reason: string };
