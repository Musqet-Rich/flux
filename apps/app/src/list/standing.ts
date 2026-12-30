import type { SessionRow } from '@flux/protocol';

import { mayBeDirector } from './may-be-director.ts';
import { placeHolds } from './place-holds.ts';

// Where a session stands in the inbox (4-session-life, 2.3). `starting`: its box has not
// said yet, or its first turn is still to come.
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
  // The Director's session. `null`: there is none. Missing while that is not known.
  director?: string | null | undefined;
  // Those that others report to, as the box gives it: `director` for the Director.
  leads: ReadonlySet<string>;
}

const aDay = 24 * 60 * 60 * 1000;

const needsYou = ({ state }: SessionRow): boolean => state?.run === 'needs_you';

const isUnseen = ({ seen, state }: SessionRow): boolean =>
  state?.turn !== undefined && state.turn !== null && state.turn.id !== seen;

const isQuiet = (row: SessionRow, judge: Judge): boolean => {
  const { now, settleAfter } = judge;
  if (settleAfter === 'off' || mayBeDirector(row, judge)) return false;
  if ((row.reportsTo ?? undefined) !== undefined || needsYou(row) || isUnseen(row)) return false;
  if (row.queued > 0 || (row.state?.background ?? []).length > 0) return false;
  // One that was brought back stays for as long as one in which something happened.
  const last = Math.max(row.active, row.place?.at ?? 0);
  return now - last >= settleAfter * aDay;
};

// A message waits and no turn was ever begun, so there is nothing that could be over.
const isNew = ({ state, queued }: SessionRow): boolean => state?.turn === null && queued > 0;

// The first that fits counts. The box gives the facts, and this is left to the app because it
// changes with the clock.
export const standing = (row: SessionRow, judge: Judge): Standing => {
  const { state } = row;
  if (state === undefined || state === null) return 'starting';
  if (state.doing === 'move' || state.doing === 'take') return 'moving';
  if (state.run === 'working') return 'working';
  if (state.run === 'waiting_for_account') return 'waiting';
  if (row.session !== judge.director) {
    if (placeHolds(row, judge.now)) return row.place?.place === 'snoozed' ? 'snoozed' : 'settled';
    if (isQuiet(row, judge)) return 'settled';
  }
  if (needsYou(row)) return 'needs_you';
  if (!isNew(row)) return 'finished';
  // Such as making its worktree.
  return state.doing === 'none' ? 'starting' : 'working';
};
