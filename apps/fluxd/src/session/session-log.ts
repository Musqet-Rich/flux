import type {
  EntryBodies,
  FluxItem,
  KnownEntry,
  QueueItem,
  SessionCreated,
  SessionState,
} from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import { team } from '../team/team.ts';
import { askedBefore } from './asked-before.ts';
import { chatBack } from './chat-back.ts';
import type { SessionParts } from './session-parts.ts';

type OwnersKind =
  | 'queue'
  | 'msg.user'
  | 'msg.agent'
  | 'msg.file'
  | 'turn.ended'
  | 'report'
  | 'notes'
  | 'note'
  | 'session.state';

// The box was away, and the person is asked before anything goes on by itself (4-session-life, 3.2).
export interface Away {
  // Since when. `null` if nobody can say.
  readonly since: number | null;
}

// The box was away, and is back.
export interface CameBack extends Away {
  // What waited when it came back.
  readonly waited: readonly QueueItem[];
}

// One session as the log has it now.
export interface SessionLog {
  readonly session: string;
  // From 0 to 1, by its id, and always the same. What many sessions would do at the same moment is spread
  // out by it (5-accounts, 3.4).
  readonly part: number;
  readonly now: () => number;
  readonly created: () => SessionCreated | undefined;
  readonly state: () => SessionState | undefined;
  readonly queue: () => QueueItem[];
  // The orders that are only to be known and that its agent does not have yet, the oldest first. They
  // are in no other list here, as they wait for nothing (6-director, 3.2).
  readonly toKnow: () => QueueItem[];
  // When a message was sent, by the clock of this box. Without its command here it is as if just now.
  readonly sentAt: (message: string) => number;
  // The part of the queue that need not wait for the person.
  readonly waiting: () => QueueItem[];
  // The messages that an agent was given last, whatever came of them. Not the reports that it read itself.
  readonly given: () => QueueItem[];
  // The one of this id, if it is among them.
  readonly givenOne: (id: string) => QueueItem | undefined;
  // The ids of those that were taken out of the queue. No agent has read them.
  readonly removed: () => string[];
  // All that the chat shows, the newest first. It is read from the log as far as somebody asks.
  readonly chat: () => Iterable<KnownEntry>;
  // What the agent is to hear of the sessions that it opened and the orders that it gave in this turn, its last one, if it may have
  // missed the answer. Nothing if there are none.
  readonly askedIn: (turn: string) => string | undefined;
  // The Stop that was begun and has not come to its end, by the id of its command.
  readonly openStop: () => string | undefined;
  readonly isDeleted: () => boolean;
  // Whether it reports to somebody, also if that one is not there at the moment (6-director, 2).
  readonly isManaged: () => boolean;
  // Whether it is to work in a worktree that it does not have. No turn may start before that, as it
  // would run in the folder that holds all the repos, or in the old one after the agent asked.
  readonly needsWorktree: () => boolean;
  // Whether this box is its owner, so that what it writes counts (4-session-life, 2.4).
  readonly isOurs: () => boolean;
  // The same, and what is written now is of the term that this box has.
  readonly isCurrent: () => boolean;
  // Entries are of the term this box had when this was called last, or at first. So what is left of
  // a turn never counts as written by a later owner, not even if that is this box again.
  readonly renewTerm: () => void;
  readonly term: () => number;
  readonly entry: <K extends OwnersKind>(kind: K, body: EntryBodies[K]) => Draft;
  // The fields of its state that change. The others stay.
  readonly change: (change: Partial<SessionState>) => Draft;
}

const partOf = (session: string): number =>
  Array.from(session, (letter) => letter.codePointAt(0) ?? 0).reduce(
    (sum, code) => (sum * 31 + code) % 997,
    0,
  ) / 997;

// Such an item brought the agent nothing.
const reportsRead = 'reports_read' satisfies FluxItem;
const isGiven = ({ status, what }: QueueItem): boolean =>
  status === 'given' && what !== reportsRead;

// Whether a session of this state is to work in a worktree that it does not have: as it was opened, or
// as its agent asked for one.
const lacksWorktree = (state: SessionState | undefined): boolean =>
  ((state?.repo ?? null) !== null && (state?.folder ?? null) === null) ||
  (state?.afterTurn?.worktree ?? null) !== null;

const ownerOf = (log: SessionParts['log'], session: string): { box: string; term: number } => {
  const [last] = log.values('session.owner', session);
  return { box: last?.body.box ?? ids.boxOf(session), term: last?.term ?? 1 };
};

type Queued = Pick<
  SessionLog,
  'queue' | 'toKnow' | 'sentAt' | 'waiting' | 'given' | 'givenOne' | 'removed'
>;

const queueOf = ({ log, now }: Pick<SessionParts, 'log' | 'now'>, session: string): Queued => {
  const queue = (): QueueItem[] => log.queue(session).map(({ body }) => body);
  const withStatus = (which: QueueItem['status']): QueueItem[] =>
    log
      .values('queue', session)
      .map(({ body }) => body)
      .filter(({ status }) => status === which);
  return {
    queue,
    toKnow: () => log.toKnow(session).map(({ body }) => body),
    sentAt: (message) => {
      const sent = log.command(message);
      return sent ? log.toOurs(ids.boxOf(sent.log), sent.time) : now();
    },
    waiting: () => queue().filter(({ status }) => status === 'waiting'),
    given: () => withStatus('given').filter((one) => isGiven(one)),
    givenOne: (id) => {
      const one = log.queueItem(session, id)?.body;
      return one && isGiven(one) ? one : undefined;
    },
    removed: () => withStatus('removed').map(({ id }) => id),
  };
};

export const sessionLog = (
  { box, log, now }: Pick<SessionParts, 'box' | 'log' | 'now'>,
  session: string,
): SessionLog => {
  const owner = (): { box: string; term: number } => ownerOf(log, session);
  let { term } = owner();
  const state = (): SessionState | undefined => log.values('session.state', session)[0]?.body;
  return {
    session,
    get part() {
      return partOf(session);
    },
    now,
    created: () => log.values('session.created', session)[0]?.body,
    state,
    ...queueOf({ log, now }, session),
    chat: () => chatBack(log, session),
    askedIn: (turn) => askedBefore(log, session, turn),
    openStop: () =>
      log
        .openCommands()
        .map(({ body }) => body)
        .find(
          ({ id, to, name }) =>
            to === session && name === 'session.stop' && log.results(id).length > 0,
        )?.id,
    isDeleted: () => log.values('session.deleted', session)[0]?.body.deleted === true,
    isManaged: () => ['lead', 'builder'].includes(team.roleNow(log, session)),
    needsWorktree: () => lacksWorktree(state()),
    isOurs: () => owner().box === box,
    isCurrent: () => owner().box === box && owner().term === term,
    renewTerm: () => {
      ({ term } = owner());
    },
    term: () => term,
    entry: (kind, body) => ({ kind, session, term, body }),
    change: (change) => ({
      kind: 'session.state',
      session,
      term,
      // `since` is when it entered `run`, so only a new one moves it.
      body: {
        ...change,
        ...(change.run !== undefined && change.run !== state()?.run && { since: now() }),
      },
      // The owner holds the whole state: of a list, what is not in it any more is gone.
      understands: () => true,
    }),
  };
};
