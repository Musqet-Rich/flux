import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { team } from '../team/team.ts';
import type { PushFile } from './push-file.ts';

// These are about the box, and so the same for all that work on it.
const ofTheBox = new Set<unknown>([
  'sign_in',
  'other_account',
  'no_answer',
  'no_agent',
  'unusable_agent',
]);

// Under which name the file keeps who told of it. No session is called so. Nothing for a session that is
// in no team: each of those tells of itself.
const keyOf = (log: LogStore, row: SessionRow): string | undefined => {
  const { state, agent } = row;
  if (state?.run !== 'needs_you' || !ofTheBox.has(state.why)) return undefined;
  return team.roleOf(log, row) === 'ordinary' ? undefined : `trouble:${String(state.why)}:${agent}`;
};

// One that is settled keeps its trouble for ever, and nobody puts it right there. A Director cannot be.
const isInUse = (log: LogStore, row: SessionRow): boolean =>
  team.isOpen(row) || (team.isThere(row) && team.roleOf(log, row) === 'director');

export interface OneTrouble {
  // Who of the team told the phone of what this one has as well, and still has it. It can be itself.
  teller: (row: SessionRow) => string | undefined;
  // This one tells of it.
  tells: (row: SessionRow) => void;
}

// Thirteen sessions with one dead sign-in are one thing to put right, and so the phone rings once.
export const oneTrouble = (
  log: LogStore,
  file: Pick<PushFile, 'reason' | 'notice'>,
): OneTrouble => ({
  teller: (row) => {
    const key = keyOf(log, row);
    const told = key === undefined ? undefined : file.reason(key);
    const other = told === undefined ? undefined : team.row(log, told);
    return other && isInUse(log, other) && keyOf(log, other) === key ? told : undefined;
  },
  tells: (row) => {
    const key = keyOf(log, row);
    if (key === undefined || file.reason(key) === row.session) return;
    file.notice({ session: key, since: row.state?.since ?? 0 }, null, row.session);
  },
});
