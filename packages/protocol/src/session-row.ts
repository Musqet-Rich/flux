import type { Repo } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { Place } from './network-bodies.ts';
import { networkBodies } from './network-bodies.ts';
import type { SessionState } from './session-bodies.ts';
import { sessionBodies } from './session-bodies.ts';

// One line of the session list (1-log, 3.3). It holds facts, and the app works out from them
// whether a session is settled, snoozed or needs someone (4-session-life, 2.3), as that changes
// with the clock.
export interface SessionRow {
  session: string;
  agent: string;
  title: string;
  repo?: Repo | null | undefined;
  reportsTo?: string | null | undefined;
  // The box that owns it, and the ownership number.
  owner: string;
  term: number;
  state?: SessionState | null | undefined;
  place?: Place | null | undefined;
  order?: number | null | undefined;
  seen?: string | null | undefined;
  // Messages waiting or held, and when something last happened in it.
  queued: number;
  active: number;
  // When it was deleted, if it still can be brought back.
  deleted?: number | null | undefined;
}

const { isShape, isMaybe, isEither, isOneOf, isNumber, isWhole } = guards;
const { isTime, isCount, isName, isWords, isRepo } = fields;

const isPlace: Guard<Place> = (value): value is Place =>
  value !== null && networkBodies['session.mark']({ name: 'place', value });

export const sessionRow: Guard<SessionRow> = isShape<SessionRow>({
  session: ids.isSession,
  agent: isName,
  title: isWords,
  repo: isMaybe(isRepo),
  reportsTo: isMaybe(isEither(isOneOf(['director']), ids.isSession)),
  owner: ids.isMember,
  term: isWhole(1),
  state: isMaybe(sessionBodies['session.state']),
  place: isMaybe(isPlace),
  order: isMaybe(isNumber),
  seen: isMaybe(ids.isRandom),
  queued: isCount,
  active: isTime,
  deleted: isMaybe(isTime),
});
