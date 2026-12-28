import type { EntryBodies, QueueItem, SessionCreated, SessionState } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionParts } from './session-parts.ts';

type OwnersKind = 'queue' | 'msg.user' | 'msg.agent' | 'turn.ended' | 'note' | 'session.state';

// One session as the log has it now.
export interface SessionLog {
  readonly session: string;
  readonly now: () => number;
  readonly created: () => SessionCreated | undefined;
  readonly state: () => SessionState | undefined;
  readonly queue: () => QueueItem[];
  readonly isDeleted: () => boolean;
  // Whether this box is its owner, so that what it writes counts (4-session-life, 2.4).
  readonly isOurs: () => boolean;
  readonly entry: <K extends OwnersKind>(kind: K, body: EntryBodies[K]) => Draft;
  // The fields of its state that change. The others stay.
  readonly change: (change: Partial<SessionState>) => Draft;
}

export const sessionLog = (
  { box, log, reads, now }: Pick<SessionParts, 'box' | 'log' | 'reads' | 'now'>,
  session: string,
): SessionLog => {
  const owner = (): { box: string; term: number } => {
    const [last] = log.values('session.owner', session);
    return { box: last?.body.box ?? ids.boxOf(session), term: last?.term ?? 1 };
  };
  const state = (): SessionState | undefined => log.values('session.state', session)[0]?.body;
  return {
    session,
    now,
    created: () => log.values('session.created', session)[0]?.body,
    state,
    queue: () => reads.queue(session),
    isDeleted: () => log.values('session.deleted', session)[0]?.body.deleted === true,
    isOurs: () => owner().box === box,
    entry: (kind, body) => ({ kind, session, term: owner().term, body }),
    change: (change) => ({
      kind: 'session.state',
      session,
      term: owner().term,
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
