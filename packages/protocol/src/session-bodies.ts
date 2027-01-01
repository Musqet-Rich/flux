import { changedFiles } from './changed-files.ts';
import type { Place, Repo } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { Message } from './message.ts';
import { message } from './message.ts';
import { reply } from './reply.ts';
import type { SessionState, WhyCode } from './session-state.ts';
import { sessionState } from './session-state.ts';
import type { TurnHow } from './turn-how.ts';
import { turnHow } from './turn-how.ts';

// What the entries about a session hold (4-session-life, 2.1; 6-director, 2; 3-security, 3.7).
//
// In a value, a field with `null` in its type may be missing too: `null` says there is none, and
// missing says the writer did not know the field. A writer of 3.0 always writes it.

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

// The queue goes by the first entry each item ever had (`stamps`), and then by `queueOrder`. The entry in
// force is a later one, so going by that would put a returned message last.
export interface QueueItem {
  // The id of the message, and of the command that brought it, if one did.
  id: string;
  // `operator`, `flux`, or `session:<id>`.
  from: string;
  // Of one from `flux`, what it is: a `FluxItem`. Missing in those from before that was said: they are all
  // of its work (`fluxItem`).
  what?: string | null | undefined;
  mode: 'steer' | 'queue';
  status: 'waiting' | 'held' | 'given' | 'removed';
  // Of an order: the agent is only to know of it. It starts no turn and goes in front of the next message
  // that does. Its mode is `queue`.
  onlyToKnow?: boolean | null | undefined;
  // Of an order: to how many sessions it was given, if to more than this one. Its agent is told, so that
  // it does not pass it on.
  sentTo?: number | null | undefined;
  // The turn it was given in. Of a wake that was removed: the turn that failed before it was read, if
  // that is why.
  turn?: string | null | undefined;
  // The reports that its agent gets with it, or has read by then. `upTo`, which only a Director that is
  // new to its Leads gets, counts the earlier ones of the same session as well.
  reports?: { id: string; upTo?: boolean | null | undefined }[] | null | undefined;
  // Of a wake: the orders of this manager that came to nothing, by the ids of their commands.
  orders?: { id: string }[] | null | undefined;
  // Of a wake of the Director: the Leads it is told of, as they get nothing of what waits for them.
  stuck?: { id: string }[] | null | undefined;
  // Only until it is given. Then the text is in `msg.user`.
  message?: Message | null | undefined;
}

export interface UserMessage extends Message {
  id: string;
  from: string;
  turn: string;
}

export interface AgentMessage {
  turn: string;
  text: string;
  // As in `Message`.
  whole?: string | null | undefined;
}

// One model in one turn, and only once in the list. What the agent does not give is left out, never 0. A number below zero is
// kept and does not count (3-security, 3.5).
export interface Usage {
  // Of the model.
  name: string;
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

// A file that the agent gave the person. The file itself is in the folder that the box shares with all
// its sessions, and only there: this says where, and how it was then. Of the box that wrote the entry.
export interface SentFile {
  id: string;
  turn: string;
  name: string;
  size: number;
  // From that folder. Without it the entry is from before there was one, and nobody has the file.
  path?: string | null | undefined;
  // What `files.read` said of it then. Another one since: it was changed.
  version?: string | null | undefined;
  // What the agent says of it, in one line.
  note?: string | null | undefined;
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
  // Missing if not known, as after a takeover or from an agent that does not say. Shown as nothing,
  // never as 0.
  tools?: number | null | undefined;
  files?: number | null | undefined;
  fast?: boolean | null | undefined;
  usage?: Usage[] | null | undefined;
}

// Buttons under the agent's question. A later set in the same turn replaces the earlier one. To the
// agent the answer is a message like any other.
export interface Choices {
  turn: string;
  options: string[];
}

// Why Flux wrote a report itself: for what the session is in Needs you, how its turn ended, or one of
// these. A turn ended without a report, somebody stopped it, it ended by compacting, or three in a row
// failed for the same reason.
export type ReportCode = WhyCode | 'no_report' | 'stopped' | 'compacted' | 'failed_again';

export interface Report {
  id: string;
  turn?: string | null | undefined;
  // Flux itself writes `stopped`, with the reason in `status`.
  kind: 'progress' | 'done' | 'blocked' | 'question' | 'stopped';
  needs: 'none' | 'manager' | 'operator';
  // Only if Flux wrote it: a `ReportCode` in 3.0. A reader that meets another one goes by the rest.
  code?: string | null | undefined;
  // Too long for an entry is refused, never cut. So are `notes`.
  status: string;
  next?: string | null | undefined;
}

export interface Visual {
  // The agent's page, and its version in words.
  page: string;
  text: string;
}

export interface SessionNote {
  text: string;
  // The context was cleared here, and from here on the agent has another history, with this id.
  history?: string | null | undefined;
  // The agent had the phone of the operator rung with these words, in this turn.
  push?: string | null | undefined;
}

export interface SessionBodies {
  'session.created': SessionCreated;
  'session.owner': SessionOwner;
  'session.state': SessionState;
  queue: QueueItem;
  'msg.user': UserMessage;
  'msg.agent': AgentMessage;
  'msg.file': SentFile;
  'turn.ended': TurnEnded;
  note: SessionNote;
  visual: Visual;
  'session.deleted': { deleted: boolean };
  choices: Choices;
  report: Report;
  notes: { text: string };
}

const { isShape, isOneOf, isMaybe, isEither, isList, isText, isMatch, isBoolean, isNumber } =
  guards;
const { isCount, isName, isWords, isPlace, isRepo, isAttachments } = fields;

const isFrom = isEither(isOneOf(['operator', 'flux']), isMatch(/^session:[\w-]{22}-[\w-]{1,64}$/u));

const isUsage = isShape<Usage>({
  name: isName,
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

type Bodies = { [K in keyof SessionBodies]: Guard<SessionBodies[K]> };

export const sessionBodies: Bodies = {
  'session.created': isShape<SessionCreated>({
    agent: isName,
    repo: isMaybe(isRepo),
    reportsTo: isMaybe(isEither(isOneOf(['director']), ids.isSession)),
    title: isWords,
    message,
  }),
  'session.owner': isShape<SessionOwner>({
    box: ids.isMember,
    how: isOneOf(['handed', 'taken']),
    position: isPlace,
  }),
  'session.state': sessionState,
  queue: isShape<QueueItem>({
    id: ids.isRandom,
    from: isFrom,
    what: isMaybe(isText(64)),
    mode: isOneOf(['steer', 'queue']),
    status: isOneOf(['waiting', 'held', 'given', 'removed']),
    onlyToKnow: isMaybe(isBoolean),
    sentTo: isMaybe(isCount),
    turn: isMaybe(ids.isRandom),
    reports: isMaybe(
      isList(
        isShape<{ id: string; upTo?: boolean | null | undefined }>({
          id: ids.isRandom,
          upTo: isMaybe(isBoolean),
        }),
      ),
    ),
    orders: isMaybe(isList(isShape<{ id: string }>({ id: ids.isRandom }))),
    stuck: isMaybe(isList(isShape<{ id: string }>({ id: ids.isSession }))),
    message: isMaybe(message),
  }),
  'msg.user': isShape<UserMessage>({
    id: ids.isRandom,
    from: isFrom,
    turn: ids.isRandom,
    text: isWords,
    attachments: isAttachments,
    whole: isMaybe(ids.isRandom),
    reply: isMaybe(reply),
  }),
  'msg.agent': isShape<AgentMessage>({
    turn: ids.isRandom,
    text: isWords,
    whole: isMaybe(ids.isRandom),
  }),
  'msg.file': isShape<SentFile>({
    id: ids.isRandom,
    turn: ids.isRandom,
    name: isName,
    size: isCount,
    path: isMaybe(changedFiles.isPath),
    version: isMaybe(isName),
    note: isMaybe(isName),
  }),
  'turn.ended': isShape<TurnEnded>({
    turn: ids.isRandom,
    how: turnHow,
    reason: isMaybe(isName),
    read: isList(ids.isRandom),
    unsure: isMaybe(isList(ids.isRandom)),
    account: isMaybe(isName),
    tools: isMaybe(isCount),
    files: isMaybe(isCount),
    fast: isMaybe(isBoolean),
    usage: isMaybe(isList(isUsage)),
  }),
  note: isShape<SessionNote>({
    text: isWords,
    history: isMaybe(ids.isRandom),
    push: isMaybe(ids.isRandom),
  }),
  visual: isShape<Visual>({ page: isText(200 * 1024), text: isWords }),
  'session.deleted': isShape<{ deleted: boolean }>({ deleted: isBoolean }),
  choices: isShape<Choices>({
    turn: ids.isRandom,
    options: (value): value is string[] => isList(isText(200), 20)(value) && value.length > 0,
  }),
  report: isShape<Report>({
    id: ids.isRandom,
    turn: isMaybe(ids.isRandom),
    kind: isOneOf(['progress', 'done', 'blocked', 'question', 'stopped']),
    needs: isOneOf(['none', 'manager', 'operator']),
    code: isMaybe(isText(64)),
    status: isWords,
    next: isMaybe(isWords),
  }),
  notes: isWordsOnly,
};
