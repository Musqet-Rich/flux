import type { SessionRow } from '@flux/protocol';

import { longSettled } from './long-settled.ts';
import type { ReadsFrom } from './reading.ts';
import { sessionRows } from './session-rows.ts';

// To work out all of them at once is quicker than more than these one after the other.
const oneByOne = 20;

// Of these sessions, as an app is given them.
export const changedRows = (
  { store, now }: Pick<ReadsFrom, 'store' | 'now'>,
  sessions: ReadonlySet<string>,
): SessionRow[] => {
  const rows =
    sessions.size > oneByOne
      ? sessionRows(store).filter(({ session }) => sessions.has(session))
      : [...sessions].flatMap((session) => sessionRows(store, session));
  const time = now();
  return rows.map((row) => longSettled(row, time));
};
