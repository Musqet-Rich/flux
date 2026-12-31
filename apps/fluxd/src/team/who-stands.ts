import type { SessionState } from '@flux/protocol';

import { settledByHand } from '../answers/settled-by-hand.ts';
import type { LogStore } from '../log/log-store.ts';

type Kind = 'session.deleted' | 'session.mark' | 'session.state';

// Asking for one session costs about as much as reading this many of a kind at once.
const forOne = 4;

// How each of these sessions stands, without the row of any: over the years a manager has thousands that
// are closed, and a row costs a millisecond in which fluxd does nothing else. `ofAll`: how many sessions the
// log has.
export const whoStands = (
  log: Pick<LogStore, 'values'>,
  sessions: readonly string[],
  ofAll: number,
): ((session: string) => 'open' | 'settled' | 'deleted') => {
  const read = <K extends Kind>(kind: K): ReturnType<typeof log.values<K>> =>
    sessions.length * forOne < ofAll
      ? sessions.flatMap((one) => log.values(kind, one))
      : log.values(kind);
  const deleted = new Set(
    read('session.deleted').flatMap(({ session, body }) => (body.deleted ? [session] : [])),
  );
  const states = new Map<string | undefined, SessionState>(
    read('session.state').map(({ session, body }) => [session, body]),
  );
  const settled = new Set(
    read('session.mark').flatMap(({ session, body }) => {
      if (body.name !== 'place') return [];
      const row = { place: body.value, state: states.get(session) ?? null };
      return settledByHand(row) === undefined ? [] : [session];
    }),
  );
  return (session) => {
    if (deleted.has(session)) return 'deleted';
    return settled.has(session) ? 'settled' : 'open';
  };
};
