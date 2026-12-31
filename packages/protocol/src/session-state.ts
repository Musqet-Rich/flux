import type { Repo } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { FoundSignIn } from './sign-in.ts';
import { signIn } from './sign-in.ts';
import type { TurnHow } from './turn-how.ts';
import { turnHow } from './turn-how.ts';

// The body of `session.state` (4-session-life, 2.1 and 2.2). As in `session-bodies`, a field with
// `null` in its type may be missing too.

export interface LatestTurn {
  id: string;
  openedBy: 'message' | 'carry_on' | 'agent';
  ended?: number | null | undefined;
  how?: TurnHow | null | undefined;
}

// What a session waits for with a pull request, and since when. That it is merged, closed or reviewed ends
// a wait too.
export interface PullRequestWait {
  // By the clock of its owner. What was seen before that does not count.
  since: number;
  // The commit whose checks it is about, if the agent named one.
  commit?: string | null | undefined;
  // The name of a check that must be among them, if the agent named one.
  check?: string | null | undefined;
}

// Conflicts of a pull request with its base branch. They are others once its last commit is another, or
// once they were gone in between.
export interface PullRequestConflict {
  // Its last commit when they were seen.
  commit?: string | null | undefined;
  // Whether the session was told of them. It is told once.
  told: boolean;
}

export interface PullRequest {
  // `example.com/team/web#12`: how an item is found when a value is carried over.
  id: string;
  state: 'open' | 'merged' | 'closed';
  // Its last commit, when last looked at.
  head?: string | null | undefined;
  // Whether the session still waits for it.
  waits: boolean;
  // Counts only while `waits` is yes, and may be missing then too.
  wait?: PullRequestWait | null | undefined;
  // From here on as last looked at, and missing until then. The words are somebody else's.
  title?: string | null | undefined;
  // What tests it as it stands now has come to. `null`: nothing does. `unknown`: that cannot be read,
  // as with a sign-in that may see the pull request and not its tests.
  checks?: 'running' | 'passed' | 'failed' | 'unknown' | null | undefined;
  review?: 'required' | 'approved' | 'changes' | null | undefined;
  // `null`: none that GitHub knows of.
  conflict?: PullRequestConflict | null | undefined;
  // Why its owner cannot look at it now, so that the rest may be out of date.
  trouble?: PullRequestTrouble | null | undefined;
  // Since when, by the clock of its owner. The rest is as old as that.
  troubleSince?: number | null | undefined;
}

// Its box lacks the program that asks (`no_program`) or is not signed in with it, that sign-in cannot
// see it or it is gone (`refused`), or for some time no answer came.
export type PullRequestTrouble = 'no_program' | 'signed_out' | 'refused' | 'no_answer';

// A command or subagent that goes on after the turn. `task.stop` names its id.
export interface BackgroundWork {
  id: string;
  title: string;
  since?: number | null | undefined;
  // `agent` or `command` in 3.0. Missing if its box cannot tell. What a reader does not know is told as
  // a command.
  sort?: string | null | undefined;
}

// `service` is for either state, `no_account` for Waiting for account, the rest for Needs you.
export type WhyCode =
  | 'question'
  | 'failed'
  | 'cut'
  | 'worktree_failed'
  | 'held'
  | 'away'
  | 'context_full'
  // Something was found (`foundSignIns`), and waits for the person's answer.
  | 'sign_in'
  // The account's folder is signed in to another account, or `claude auth status` gave no answer.
  | 'other_account'
  | 'no_answer'
  // The agent on its box does not start, or lacks something Flux needs. A note says what.
  | 'unusable_agent'
  | 'service'
  | 'no_account'
  // Nothing on its box can run its agent. The messages wait until something can.
  | 'no_agent';

export interface CompactPoint {
  at: number;
  setting: number;
  // `window`: the model has no room for more. `room`: compacting left too little room below the
  // setting. A reader that meets another one from a later 3.x shows the size without the reason.
  why: string;
}

// The history that the agent of a session has since its context was cleared. Until then it is called by
// the random part of the session's own id.
export interface HistoryBegun {
  id: string;
  // The last turn that is not in it.
  after: string;
}

// Which instructions for all agents its agent was given last (4-session-life, 3.8). `now` and `before`
// tell one text from another and are not the text. `null` is none, and `old` is one that the agent may
// know only in part, as its context was compacted.
export interface InstructionsGiven {
  now?: string | null | undefined;
  // What it had been given before that. That counts again if the message was not read.
  before?: string | null | undefined;
  // They went in front of this message, in this turn.
  message: string;
  turn: string;
  // `contextCompacted` as it was then.
  compacted?: number | null | undefined;
  // Nobody can tell whether that message was read, so they go again with the next one.
  unsure?: boolean | null | undefined;
}

// The same of the card that says what a session is in a team (6-director, 3.1). `role`: what it said that it is.
export interface CardGiven extends InstructionsGiven {
  role?: string | null | undefined;
}

export interface SessionState {
  run: 'working' | 'waiting_for_account' | 'needs_you' | 'finished';
  // When it entered `run`. A snoozed session shows again if this is Needs you and later than the
  // `at` of its place.
  since?: number | null | undefined;
  // Why it is in Needs you or Waiting for account: a `WhyCode` in 3.0. A reader that meets a code from a later 3.x
  // shows the state without the reason.
  why?: string | null | undefined;
  // Since when its box was away, if `why` is `away`. Left as it was once that is over, and missing or
  // `null` if nobody can say.
  awaySince?: number | null | undefined;
  // A new one falls under gate 2 (2-messages-versions, 2.6).
  doing: 'none' | 'turn' | 'compact' | 'stop' | 'worktree' | 'move' | 'take';
  // What waits for the turn to end: `then` in the design, a name JavaScript keeps for promises.
  afterTurn?:
    | {
        move?: { box: string } | null | undefined;
        worktree?: { repo: Repo; branch?: string | null | undefined } | null | undefined;
        // Somebody asked for the context to be compacted.
        compact?: { keep?: string | null | undefined } | null | undefined;
      }
    | null
    | undefined;
  turn?: LatestTurn | null | undefined;
  // What the agent left running. With any, a session does not settle by itself.
  background?: BackgroundWork[] | null | undefined;
  // Tokens: now, and after the last compaction.
  context?: number | null | undefined;
  contextCompacted?: number | null | undefined;
  // At which size this session compacts, if that is not what the setting says. It holds only for the
  // value of the setting that it names.
  compactAt?: CompactPoint | null | undefined;
  // `null`: its context was never cleared. The ones before stand in the notes of the chat.
  history?: HistoryBegun | null | undefined;
  folder?: string | null | undefined;
  repo?: Repo | null | undefined;
  branch?: string | null | undefined;
  pullRequests?: PullRequest[] | null | undefined;
  // Found together, and one question to the person (5-accounts, 3.6). Nothing is sent until it is
  // answered.
  foundSignIns?: FoundSignIn[] | null | undefined;
  // Only if chosen for this session.
  model?: string | null | undefined;
  effort?: string | null | undefined;
  // The model that answered last, by its full name, and the turn it did that in. Taken from the
  // answers, so it can be another one than was chosen.
  answered?: { turn: string; model: string } | null | undefined;
  instructions?: InstructionsGiven | null | undefined;
  // Missing in a session that never had a role.
  card?: CardGiven | null | undefined;
}

const { isShape, isOneOf, isMaybe, isList, isText, isBoolean } = guards;
const { isTime, isCount, isName, isFolder, isWords, isRepo } = fields;

const isLatestTurn = isShape<LatestTurn>({
  id: ids.isRandom,
  openedBy: isOneOf(['message', 'carry_on', 'agent']),
  ended: isMaybe(isTime),
  how: isMaybe(turnHow),
});

const isPullRequest = isShape<PullRequest>({
  id: isText(1100),
  state: isOneOf(['open', 'merged', 'closed']),
  head: isMaybe(isName),
  waits: isBoolean,
  wait: isMaybe(
    isShape<PullRequestWait>({ since: isTime, commit: isMaybe(isName), check: isMaybe(isName) }),
  ),
  title: isMaybe(isText(300)),
  checks: isMaybe(isOneOf(['running', 'passed', 'failed', 'unknown'])),
  review: isMaybe(isOneOf(['required', 'approved', 'changes'])),
  conflict: isMaybe(isShape<PullRequestConflict>({ commit: isMaybe(isName), told: isBoolean })),
  trouble: isMaybe(isOneOf(['no_program', 'signed_out', 'refused', 'no_answer'])),
  troubleSince: isMaybe(isTime),
});

const given = {
  now: isMaybe(ids.isRandom),
  before: isMaybe(ids.isRandom),
  message: ids.isRandom,
  turn: ids.isRandom,
  compacted: isMaybe(isCount),
  unsure: isMaybe(isBoolean),
};

const isAfterTurn = isShape<NonNullable<SessionState['afterTurn']>>({
  move: isMaybe(isShape<{ box: string }>({ box: ids.isMember })),
  worktree: isMaybe(
    isShape<{ repo: Repo; branch?: string | null | undefined }>({
      repo: isRepo,
      branch: isMaybe(isName),
    }),
  ),
  compact: isMaybe(isShape<{ keep?: string | null | undefined }>({ keep: isMaybe(isText(2000)) })),
});

const isCompactPoint = isShape<CompactPoint>({ at: isCount, setting: isCount, why: isText(64) });

const isHistoryBegun = isShape<HistoryBegun>({ id: ids.isRandom, after: ids.isRandom });

const isBackgroundWork = isShape<BackgroundWork>({
  id: ids.isRandom,
  title: isWords,
  since: isMaybe(isTime),
  sort: isMaybe(isText(64)),
});

export const sessionState: Guard<SessionState> = isShape<SessionState>({
  run: isOneOf(['working', 'waiting_for_account', 'needs_you', 'finished']),
  since: isMaybe(isTime),
  why: isMaybe(isText(64)),
  awaySince: isMaybe(isTime),
  doing: isOneOf(['none', 'turn', 'compact', 'stop', 'worktree', 'move', 'take']),
  afterTurn: isMaybe(isAfterTurn),
  turn: isMaybe(isLatestTurn),
  background: isMaybe(isList(isBackgroundWork)),
  context: isMaybe(isCount),
  contextCompacted: isMaybe(isCount),
  compactAt: isMaybe(isCompactPoint),
  history: isMaybe(isHistoryBegun),
  folder: isMaybe(isFolder),
  repo: isMaybe(isRepo),
  branch: isMaybe(isName),
  pullRequests: isMaybe(isList(isPullRequest)),
  foundSignIns: isMaybe(signIn.isFoundList),
  model: isMaybe(isName),
  effort: isMaybe(isName),
  answered: isMaybe(
    isShape<{ turn: string; model: string }>({ turn: ids.isRandom, model: isName }),
  ),
  instructions: isMaybe(isShape<InstructionsGiven>(given)),
  card: isMaybe(isShape<CardGiven>({ ...given, role: isMaybe(isName) })),
});
