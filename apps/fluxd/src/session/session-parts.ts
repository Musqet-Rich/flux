import type { AccountUsed, Agent } from '../agent/agent.ts';
import type { Attachments } from '../attachments/attachments.ts';
import type { Details } from '../details/details.ts';
import type { LogStore } from '../log/log-store.ts';
import type { Notes } from '../notes/open-notes.ts';
import type { Github } from '../pull-requests/open-github.ts';
import type { PullRequestLooks } from '../pull-requests/pull-request-looks.ts';
import type { Repos } from '../repos/open-repos.ts';
import type { Patience } from '../team/patience.ts';
import type { Live } from './live.ts';

export interface AgentHere {
  readonly agent: Agent;
  // The name of the model it uses if nobody chose one.
  readonly ownModel: string;
}

export interface AccountUse {
  // An agent said it of the account that pays for it.
  readonly heard: (account: string, used: AccountUsed) => void;
  // Writes what had to wait: of this one, whose turn was refused just now.
  readonly writeNow: (account: string) => void;
  // Or of any, if it is time. To be called all the time.
  readonly writeDue: () => void;
}

// Where an agent of this box finds its sign-in.
export interface SignInHere {
  readonly env: Readonly<Record<string, string>>;
  readonly accountFolder?: string;
}

// What every session on this box shares.
export interface SessionParts {
  readonly box: string;
  readonly log: LogStore;
  // By the name that `session.created` gives. Nothing for one that Flux knows and this box cannot
  // run: its messages wait.
  readonly agents: ReadonlyMap<string, AgentHere | undefined>;
  readonly signIn: () => SignInHere;
  // Where the agent of a session without a repo starts.
  readonly reposFolder: string;
  // Knows the repos of this box. Makes the folder of a session that works in one, has what its agent
  // gives the person in the shared one, and removes it.
  readonly repos: Pick<
    Repos,
    'list' | 'worktree' | 'check' | 'files' | 'leaving' | 'isClean' | 'isGone' | 'forget' | 'finish'
  >;
  // What GitHub says of a pull request at this moment.
  readonly github: Pick<Github, 'ask'>;
  // What this box can do (2-messages-versions, 2.6).
  readonly features: readonly string[];
  // Ends all that a session had started and that still runs. Resolves once it is gone, and rejects
  // if that cannot be said.
  readonly endLeftovers: (session: string) => Promise<void>;
  // Whether a command that the operator typed still runs in this folder, or in one in it.
  readonly hasCommand: (folder: string) => boolean;
  // Must never be called back from inside a step: `runSessions` sees to that.
  readonly live: (live: Live) => void;
  // What stays of the tools once they were shown. Never throws.
  readonly details: Pick<Details, 'started' | 'ended' | 'over' | 'titlesOf'>;
  // The files that came with messages.
  readonly attachments: Pick<Attachments, 'path' | 'content' | 'hasAll' | 'at' | 'take' | 'watch'>;
  readonly notes: Pick<Notes, 'path' | 'begin' | 'read'>;
  // What was last seen of pull requests, and a look at one that no session has.
  readonly pullRequests: Pick<PullRequestLooks, 'last' | 'look'>;
  // Which managers of this box get nothing of what waits for them.
  readonly patience: Pick<Patience, 'started' | 'beat' | 'stuckSince'>;
  // How much of each account is used, as the agents say it.
  readonly accountUse: AccountUse;
  // Something could not be written, so it was not done either. For the person at this box.
  readonly trouble: (error: unknown) => void;
  // To be asked before anything is given to an agent: nothing goes out before it is known how long the
  // computer slept (4-session-life, 3.7). Nothing if it did not sleep. Else this resolves once every
  // session was looked at after it, and asked about if need be.
  readonly waking: () => Promise<void> | undefined;
  // Whether no turn may begin, as fluxd is about to end for an update. What runs goes on, and what is sent
  // waits.
  readonly isPaused: () => boolean;
  // When an update that waits for the turns that run cuts them at the latest. Nothing if none waits, or if it
  // does not wait any more.
  readonly cutsAt: () => number | undefined;
  // Whether the last fluxd was ended by an update, and so was what it left open.
  readonly isUpdated?: boolean;
  readonly now: () => number;
  // A uuid.
  readonly newId: () => string;
}
