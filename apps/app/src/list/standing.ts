import type { SessionRow } from '@flux/protocol';

// Where a session stands in the inbox (4-session-life, 2.3). `starting`: its box has not said yet.
export type Standing =
  | 'starting'
  | 'working'
  | 'waiting'
  | 'moving'
  | 'snoozed'
  | 'settled'
  | 'needs_you'
  | 'finished';

export interface Judge {
  // By the clock of the box.
  now: number;
  // Days, as the setting has it.
  settleAfter: number | 'off';
  // The Director's session, if it is known.
  director?: string | undefined;
}

const aDay = 24 * 60 * 60 * 1000;

const needsYou = ({ state }: SessionRow): boolean => state?.run === 'needs_you';

const isSnoozed = ({ place, state }: SessionRow, now: number): boolean => {
  if (place?.place !== 'snoozed' || (place.until ?? 0) <= now) return false;
  return state?.run !== 'needs_you' || (state.since ?? 0) <= (place.at ?? 0);
};

const isSettledByHand = ({ place, state }: SessionRow): boolean =>
  place?.place === 'settled' && (place.turn ?? undefined) === (state?.turn?.id ?? undefined);

const isUnseen = ({ seen, state }: SessionRow): boolean =>
  state?.turn !== undefined && state.turn !== null && state.turn.id !== seen;

const isQuiet = (row: SessionRow, { now, settleAfter }: Judge): boolean => {
  if (settleAfter === 'off') return false;
  if ((row.reportsTo ?? undefined) !== undefined || needsYou(row) || isUnseen(row)) return false;
  if (row.queued > 0 || (row.state?.background ?? []).length > 0) return false;
  // One that was brought back stays for as long as one in which something happened.
  const last = Math.max(row.active, row.place?.at ?? 0);
  return now - last >= settleAfter * aDay;
};

// The first that fits counts. The box gives the facts, and this is left to the app because it
// changes with the clock.
export const standing = (row: SessionRow, judge: Judge): Standing => {
  const { state } = row;
  if (state === undefined || state === null) return 'starting';
  if (state.doing === 'move' || state.doing === 'take') return 'moving';
  if (state.run === 'working') return 'working';
  if (state.run === 'waiting_for_account') return 'waiting';
  if (row.session !== judge.director) {
    if (isSnoozed(row, judge.now)) return 'snoozed';
    if (isSettledByHand(row) || isQuiet(row, judge)) return 'settled';
  }
  return needsYou(row) ? 'needs_you' : 'finished';
};
