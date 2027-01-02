import type { SessionRow } from '@flux/protocol';

import { describeSession } from './describe-session.ts';
import type { InboxItem } from './inbox.ts';
import type { Standing } from './standing.ts';
import type { TeamNotes } from './team-notes.ts';

// What a row has to say because of its team: before the rest of its line, and after it.
export interface RowNotes {
  first?: string | undefined;
  last?: string | undefined;
}

const notes = (row: SessionRow, standing: Standing, of: TeamNotes): RowNotes => {
  if (standing !== 'settled') return { first: of.leadGone(row), last: of.settledUnder(row) };
  const by = row.place?.place === 'settled' ? of.putBy(row) : undefined;
  return { first: by === undefined ? undefined : `Settled by ${by}` };
};

// What a row says below the title. A Lead that is gone comes first, as a long question would push it out
// of sight.
const text = (item: InboxItem, now: number, isForManager: boolean): string => {
  const { row, standing, account, notes: own = {} } = item;
  const { line } = describeSession(row, standing, now, isForManager, account);
  // It says already that it is settled.
  const main =
    standing === 'settled' && own.first !== undefined ? line.slice('Settled'.length) : line;
  const joined =
    standing === 'settled' || own.first === undefined
      ? `${own.first ?? ''}${main}`
      : `${own.first}. ${main}`;
  return own.last === undefined ? joined : `${joined}. ${own.last}`;
};

export const rowLine = { notes, text } as const;
