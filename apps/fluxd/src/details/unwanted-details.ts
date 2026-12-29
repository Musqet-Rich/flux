import type { SessionRow } from '@flux/protocol';

import { sessionRows } from '../answers/session-rows.ts';
import type { LogStore } from '../log/log-store.ts';
import { settingOf } from '../session/setting-of.ts';

interface Judge {
  now: number;
  // Days.
  settleAfter: number | 'off' | null;
  // The Director's session, if there is one.
  director: string | null;
  // Those that others report to, as the rows give it: `director` for the Director.
  leads: ReadonlySet<string>;
}

const aDay = 24 * 60 * 60 * 1000;

const isBusy = ({ state }: SessionRow): boolean =>
  state?.run === 'working' ||
  state?.run === 'waiting_for_account' ||
  state?.doing === 'move' ||
  state?.doing === 'take';

// By hand, and nothing has happened since that brings it back.
const settledByHand = ({ place, state }: SessionRow): number | undefined => {
  if (place?.place !== 'settled') return undefined;
  const at = place.at ?? undefined;
  if (at === undefined || (state?.run === 'needs_you' && (state.since ?? 0) > at)) return undefined;
  return (place.turn ?? undefined) === (state?.turn?.id ?? undefined) ? at : undefined;
};

const mayBeDirector = (row: SessionRow, { director, leads }: Judge): boolean =>
  director === null
    ? typeof row.reportsTo !== 'string' && leads.has('director')
    : row.session === director;

// Someone still has to look at it, or something in it goes on.
const isOpen = ({ state, seen, queued, reportsTo }: SessionRow): boolean => {
  const turn = state?.turn ?? undefined;
  const isUnseen = turn !== undefined && turn.id !== seen;
  const hasWork = queued > 0 || (state?.background ?? []).length > 0;
  return typeof reportsTo === 'string' || state?.run === 'needs_you' || isUnseen || hasWork;
};

const settledByItself = (row: SessionRow, judge: Judge): number | undefined => {
  const { settleAfter } = judge;
  if (typeof settleAfter !== 'number' || mayBeDirector(row, judge) || isOpen(row)) {
    return undefined;
  }
  const { place, active } = row;
  const until = place?.place === 'snoozed' ? (place.until ?? 0) : 0;
  return Math.max(Math.max(active, place?.at ?? 0) + settleAfter * aDay, until);
};

// Since when a session is settled (4-session-life, 2.3), as the app works it out for the inbox.
// May lie ahead.
const settledSince = (row: SessionRow, judge: Judge): number | undefined => {
  if ((row.state ?? undefined) === undefined || isBusy(row) || row.session === judge.director) {
    return undefined;
  }
  return settledByHand(row) ?? settledByItself(row, judge);
};

// Of which of these sessions the details go (1-log, 3.7): those settled for as long as "Keep tool
// details" says, and those deleted 7 days ago.
export const unwantedDetails = (
  kept: readonly string[],
  { store, now }: { store: LogStore; now: () => number },
): string[] => {
  const deleted = new Set(store.toErase());
  const days = settingOf(store, { sort: 'keep-details' });
  const rows = sessionRows(store);
  const judge: Judge = {
    now: now(),
    settleAfter: settingOf(store, { sort: 'settle-after' }),
    director: settingOf(store, { sort: 'director' }),
    leads: new Set(rows.flatMap(({ reportsTo }) => reportsTo ?? [])),
  };
  const settled = new Map(rows.map((row) => [row.session, settledSince(row, judge)]));
  return kept.filter((session) => {
    const since = settled.get(session);
    const isOld =
      typeof days === 'number' && since !== undefined && since + days * aDay <= judge.now;
    return isOld || deleted.has(session);
  });
};
