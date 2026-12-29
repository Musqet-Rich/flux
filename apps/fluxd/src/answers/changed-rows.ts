import type { SessionRow } from '@flux/protocol';

import { sessionRows } from './session-rows.ts';

// To work out all of them at once is quicker than more than these one after the other.
const oneByOne = 20;

// Of these sessions.
export const changedRows = (
  store: Parameters<typeof sessionRows>[0],
  sessions: ReadonlySet<string>,
): SessionRow[] =>
  sessions.size > oneByOne
    ? sessionRows(store).filter(({ session }) => sessions.has(session))
    : [...sessions].flatMap((session) => sessionRows(store, session));
