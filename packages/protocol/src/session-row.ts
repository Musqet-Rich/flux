import type { Repo } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { InboxPlace } from './network-bodies.ts';
import { networkBodies } from './network-bodies.ts';
import type { SessionState } from './session-state.ts';
import { sessionState } from './session-state.ts';

// The stamp of the entry in force for each value that can be set, as `value.set` asks for it. Left
// out if nobody has set it: a title that is still the one the session was opened with has none.
// One that was set and taken back has a stamp, though the row then shows no value.
export interface RowStamps {
  title?: number | undefined;
  place?: number | undefined;
  order?: number | undefined;
  seen?: number | undefined;
  // Of yes or no: a session that was brought back has one too.
  deleted?: number | undefined;
}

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
  place?: InboxPlace | null | undefined;
  order?: number | null | undefined;
  seen?: string | null | undefined;
  // Messages waiting or held, and when something last happened in it.
  queued: number;
  active: number;
  // When it was deleted, if it still can be brought back.
  deleted?: number | null | undefined;
  // The question that it ended its turn with, on one line, while its `why` is `question`. Missing if
  // the box has no words for it, or is an older one.
  asks?: string | null | undefined;
  // Whom its report on the last turn needs, as the report says it, while it is in Needs you and reports
  // to somebody. Missing without such a report, and from an older box.
  reportNeeds?: string | null | undefined;
  // Of the same report, and there whenever that is: its kind, and what it says as one line of at most 200
  // letters. A longer one ends in `…`, and the whole is in the chat of the session.
  reportKind?: string | null | undefined;
  reportStatus?: string | null | undefined;
  // `sessions.list` leaves this session out, as it was settled long ago. An app gets such a row only
  // for a chat that it opens, and does not put it in its list.
  unlisted?: true | undefined;
  // Left out only if nothing in it has ever been set. A change without a stamp is then right.
  stamps?: RowStamps | undefined;
}

const { isShape, isMaybe, isEither, isOneOf, isNumber, isWhole, isOptional, isText } = guards;
const { isTime, isCount, isName, isWords, isRepo } = fields;

const isPlace: Guard<InboxPlace> = (value): value is InboxPlace =>
  value !== null && networkBodies['session.mark']({ name: 'place', value });

export const sessionRow: Guard<SessionRow> = isShape<SessionRow>({
  session: ids.isSession,
  agent: isName,
  title: isWords,
  repo: isMaybe(isRepo),
  reportsTo: isMaybe(isEither(isOneOf(['director']), ids.isSession)),
  owner: ids.isMember,
  term: isWhole(1),
  state: isMaybe(sessionState),
  place: isMaybe(isPlace),
  order: isMaybe(isNumber),
  seen: isMaybe(ids.isRandom),
  queued: isCount,
  active: isTime,
  deleted: isMaybe(isTime),
  asks: isMaybe(isWords),
  reportNeeds: isMaybe(isText(64)),
  reportKind: isMaybe(isText(64)),
  reportStatus: isMaybe(isWords),
  unlisted: isOptional(isOneOf([true])),
  stamps: isOptional(
    isShape<RowStamps>({
      title: isOptional(isCount),
      place: isOptional(isCount),
      order: isOptional(isCount),
      seen: isOptional(isCount),
      deleted: isOptional(isCount),
    }),
  ),
});
