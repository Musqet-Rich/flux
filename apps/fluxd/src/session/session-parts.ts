import type { Agent, AgreedSignIn } from '../agent/agent.ts';
import type { LogStore } from '../log/log-store.ts';
import type { Live } from './live.ts';
import type { LogReads } from './log-reads.ts';

export interface AgentHere {
  readonly agent: Agent;
  // The name of the model it uses if nobody chose one.
  readonly ownModel: string;
}

// What an agent of this box signs in with.
export interface SignInHere {
  readonly env: Readonly<Record<string, string>>;
  readonly accountFolder?: string;
  readonly agreed: AgreedSignIn;
}

// What every session on this box shares.
export interface SessionParts {
  readonly box: string;
  readonly log: LogStore;
  readonly reads: LogReads;
  // By the name that `session.created` gives. Nothing for one that Flux knows and this box cannot
  // run: its messages wait.
  readonly agents: ReadonlyMap<string, AgentHere | undefined>;
  readonly signIn: () => SignInHere;
  // Where the agent of a session without a repo starts.
  readonly reposFolder: string;
  // What this box can do (2-messages-versions, 2.6).
  readonly features: readonly string[];
  // Must never be called back from inside a step: `runSessions` sees to that.
  readonly live: (live: Live) => void;
  // Something could not be written, so it was not done either. For the person at this box.
  readonly trouble: (error: unknown) => void;
  readonly now: () => number;
  // A uuid.
  readonly newId: () => string;
}
