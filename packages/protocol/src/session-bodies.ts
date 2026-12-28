import type { Attachment, Place, Repo } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// What the entries about a session hold (4-session-life, 2.1; 6-director, 2; 3-security, 3.7).
//
// In a value, a field with `null` in its type may be missing too: `null` says there is none, and
// missing says the writer did not know the field. A writer of 3.0 always writes it.

export interface Message {
  text: string;
  attachments?: Attachment[] | null | undefined;
}

export interface SessionCreated {
  agent: string;
  repo?: Repo | null | undefined;
  // Nobody, `director`, or the session of a Lead. Fixed for life.
  reportsTo?: string | null | undefined;
  title: string;
  message: Message;
}

export interface SessionOwner {
  box: string;
  how: 'handed' | 'taken';
  // What the old owner wrote after this is late.
  position: Place;
}

export type TurnHow = 'finished' | 'stopped' | 'failed' | 'cut' | 'out';

export interface LatestTurn {
  id: string;
  openedBy: 'message' | 'carry_on' | 'agent';
  ended?: number | null | undefined;
  how?: TurnHow | null | undefined;
}

export interface PullRequest {
  // `example.com/team/web#12`: how an item is found when a value is carried over.
  id: string;
  state: 'open' | 'merged' | 'closed';
  // Its last commit, when last looked at.
  head?: string | null | undefined;
  // Whether the session still waits for it.
  waits: boolean;
}

export interface SessionState {
  run: 'working' | 'waiting_for_account' | 'needs_you' | 'finished';
  // A new one falls under gate 2 (2-messages-versions, 2.6).
  doing: 'none' | 'turn' | 'compact' | 'stop' | 'worktree' | 'move' | 'take';
  // What waits for the turn to end: `then` in the design, a name JavaScript keeps for promises.
  afterTurn?:
    | {
        move?: { box: string } | null | undefined;
        worktree?: { repo: Repo; branch?: string | null | undefined } | null | undefined;
      }
    | null
    | undefined;
  turn?: LatestTurn | null | undefined;
  // Tokens: now, and after the last compaction.
  context?: number | null | undefined;
  contextCompacted?: number | null | undefined;
  folder?: string | null | undefined;
  repo?: Repo | null | undefined;
  branch?: string | null | undefined;
  pullRequests?: PullRequest[] | null | undefined;
  // Only if chosen for this session.
  model?: string | null | undefined;
  effort?: string | null | undefined;
}

export interface QueueItem {
  // The id of the message, and of the command that brought it, if one did.
  id: string;
  // `operator`, `flux`, or `session:<id>`.
  from: string;
  mode: 'steer' | 'queue';
  status: 'waiting' | 'held' | 'given' | 'removed';
  turn?: string | null | undefined;
  // The reports this wake holds. `upTo` counts the earlier ones of the same session as well.
  reports?: { id: string; upTo?: boolean | null | undefined }[] | null | undefined;
  // Only until it is given. Then the text is in `msg.user`.
  message?: Message | null | undefined;
}

export interface UserMessage extends Message {
  id: string;
  from: string;
  turn: string;
  // The detail with the whole text, if it was cut to fit an entry.
  whole?: string | null | undefined;
}

export interface AgentMessage {
  turn: string;
  text: string;
  whole?: string | null | undefined;
}

// One model in one turn. What the agent does not give is left out, never 0. A number below zero is
// kept and does not count (3-security, 3.5).
export interface Usage {
  model: string;
  input?: number | null | undefined;
  cacheRead?: number | null | undefined;
  cacheWrite5m?: number | null | undefined;
  cacheWrite1h?: number | null | undefined;
  output?: number | null | undefined;
  webSearches?: number | null | undefined;
  // The agent's own figure in dollars, and whether it was a guess.
  cost?: number | null | undefined;
  guess?: boolean | null | undefined;
}

export interface TurnEnded {
  turn: string;
  how: TurnHow;
  // A code, such as `service` when the service could not be reached.
  reason?: string | null | undefined;
  // The messages the agent had read, and those it may have.
  read: string[];
  unsure?: string[] | null | undefined;
  account?: string | null | undefined;
  tools: number;
  files: number;
  fast?: boolean | null | undefined;
  usage?: Usage[] | null | undefined;
}

export interface Report {
  id: string;
  turn?: string | null | undefined;
  // Flux itself writes `stopped`, with the reason in `status`.
  kind: 'progress' | 'done' | 'blocked' | 'question' | 'stopped';
  needs: 'none' | 'manager' | 'operator';
  status: string;
  next?: string | null | undefined;
}

export interface Visual {
  // The agent's page, and its version in words.
  page: string;
  text: string;
}

export interface SessionBodies {
  'session.created': SessionCreated;
  'session.owner': SessionOwner;
  'session.state': SessionState;
  queue: QueueItem;
  'msg.user': UserMessage;
  'msg.agent': AgentMessage;
  'turn.ended': TurnEnded;
  note: { text: string };
  visual: Visual;
  'session.deleted': { deleted: boolean };
  report: Report;
  notes: { text: string };
}

const { isShape, isOneOf, isMaybe, isEither, isList, isText, isMatch, isBoolean, isNumber } =
  guards;
const { isTime, isCount, isName, isFolder, isWords, isPlace, isRepo, isAttachments } = fields;

const isMessage = isShape<Message>({ text: isWords, attachments: isAttachments });
const isFrom = isEither(isOneOf(['operator', 'flux']), isMatch(/^session:[\w-]{22}-[\w-]{1,64}$/u));
const isHow = isOneOf(['finished', 'stopped', 'failed', 'cut', 'out']);

const isLatestTurn = isShape<LatestTurn>({
  id: ids.isRandom,
  openedBy: isOneOf(['message', 'carry_on', 'agent']),
  ended: isMaybe(isTime),
  how: isMaybe(isHow),
});

const isPullRequest = isShape<PullRequest>({
  id: isText(1100),
  state: isOneOf(['open', 'merged', 'closed']),
  head: isMaybe(isName),
  waits: isBoolean,
});

const isAfterTurn = isShape<NonNullable<SessionState['afterTurn']>>({
  move: isMaybe(isShape<{ box: string }>({ box: ids.isMember })),
  worktree: isMaybe(
    isShape<{ repo: Repo; branch?: string | null | undefined }>({
      repo: isRepo,
      branch: isMaybe(isName),
    }),
  ),
});

const isUsage = isShape<Usage>({
  model: isName,
  input: isMaybe(isNumber),
  cacheRead: isMaybe(isNumber),
  cacheWrite5m: isMaybe(isNumber),
  cacheWrite1h: isMaybe(isNumber),
  output: isMaybe(isNumber),
  webSearches: isMaybe(isNumber),
  cost: isMaybe(isNumber),
  guess: isMaybe(isBoolean),
});

const isWordsOnly = isShape<{ text: string }>({ text: isWords });

export const sessionBodies: { [K in keyof SessionBodies]: Guard<SessionBodies[K]> } = {
  'session.created': isShape<SessionCreated>({
    agent: isName,
    repo: isMaybe(isRepo),
    reportsTo: isMaybe(isEither(isOneOf(['director']), ids.isSession)),
    title: isWords,
    message: isMessage,
  }),
  'session.owner': isShape<SessionOwner>({
    box: ids.isMember,
    how: isOneOf(['handed', 'taken']),
    position: isPlace,
  }),
  'session.state': isShape<SessionState>({
    run: isOneOf(['working', 'waiting_for_account', 'needs_you', 'finished']),
    doing: isOneOf(['none', 'turn', 'compact', 'stop', 'worktree', 'move', 'take']),
    afterTurn: isMaybe(isAfterTurn),
    turn: isMaybe(isLatestTurn),
    context: isMaybe(isCount),
    contextCompacted: isMaybe(isCount),
    folder: isMaybe(isFolder),
    repo: isMaybe(isRepo),
    branch: isMaybe(isName),
    pullRequests: isMaybe(isList(isPullRequest)),
    model: isMaybe(isName),
    effort: isMaybe(isName),
  }),
  queue: isShape<QueueItem>({
    id: ids.isRandom,
    from: isFrom,
    mode: isOneOf(['steer', 'queue']),
    status: isOneOf(['waiting', 'held', 'given', 'removed']),
    turn: isMaybe(ids.isRandom),
    reports: isMaybe(
      isList(
        isShape<{ id: string; upTo?: boolean | null | undefined }>({
          id: ids.isRandom,
          upTo: isMaybe(isBoolean),
        }),
      ),
    ),
    message: isMaybe(isMessage),
  }),
  'msg.user': isShape<UserMessage>({
    id: ids.isRandom,
    from: isFrom,
    turn: ids.isRandom,
    text: isWords,
    attachments: isAttachments,
    whole: isMaybe(ids.isRandom),
  }),
  'msg.agent': isShape<AgentMessage>({
    turn: ids.isRandom,
    text: isWords,
    whole: isMaybe(ids.isRandom),
  }),
  'turn.ended': isShape<TurnEnded>({
    turn: ids.isRandom,
    how: isHow,
    reason: isMaybe(isName),
    read: isList(ids.isRandom),
    unsure: isMaybe(isList(ids.isRandom)),
    account: isMaybe(isName),
    tools: isCount,
    files: isCount,
    fast: isMaybe(isBoolean),
    usage: isMaybe(isList(isUsage)),
  }),
  note: isWordsOnly,
  visual: isShape<Visual>({ page: isText(200 * 1024), text: isWords }),
  'session.deleted': isShape<{ deleted: boolean }>({ deleted: isBoolean }),
  report: isShape<Report>({
    id: ids.isRandom,
    turn: isMaybe(ids.isRandom),
    kind: isOneOf(['progress', 'done', 'blocked', 'question', 'stopped']),
    needs: isOneOf(['none', 'manager', 'operator']),
    status: isWords,
    next: isMaybe(isWords),
  }),
  notes: isWordsOnly,
};
