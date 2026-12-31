import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { longSettled } from './long-settled.ts';
import { sessionRows } from './session-rows.ts';

type Log = Parameters<typeof sessionRows>[0] & Pick<LogStore, 'timesChanged'>;

interface Kept {
  row: SessionRow;
  // How often its session had changed before it was read.
  times: number;
}

export interface KeptRows {
  // Of all sessions, also of those that the list leaves out.
  all: () => SessionRow[];
  // Of these, as an app is given them at this time.
  changed: (sessions: ReadonlySet<string>, now: number) => SessionRow[];
}

// To work out all at once is quicker than more than these one after the other.
const oneByOne = 20;

// `sessionRows` of all sessions, with each row kept until something is written about its session. A row says
// nothing that is not in the entries of that session, but for how far the clock of a box is ahead, and the log
// counts that as a change of all that the box wrote in. What depends on the time now is not in it.
export const keptRows = (log: Log): KeptRows => {
  let kept = new Map<string, Kept>();
  const all = (): SessionRow[] => {
    const last = kept;
    const sessions = log.values('session.created').flatMap(({ session }) => session ?? []);
    // Before the rows are read, so that what changes meanwhile is read again the next time.
    const times = new Map(sessions.map((session) => [session, log.timesChanged(session)]));
    const others = sessions.filter((session) => last.get(session)?.times !== times.get(session));
    const read =
      others.length > oneByOne ? sessionRows(log) : others.flatMap((one) => sessionRows(log, one));
    const fresh = new Map(read.map((row) => [row.session, row]));
    const isOther = new Set(others);
    kept = new Map(
      sessions.flatMap((session): [string, Kept][] => {
        const row = isOther.has(session) ? fresh.get(session) : last.get(session)?.row;
        return row ? [[session, { row, times: times.get(session) ?? 0 }]] : [];
      }),
    );
    return [...kept.values()].map(({ row }) => row);
  };
  return {
    all,
    changed: (sessions, now) => {
      const rows =
        sessions.size > oneByOne
          ? all().filter(({ session }) => sessions.has(session))
          : [...sessions].flatMap((session) => sessionRows(log, session));
      return rows.map((row) => longSettled(row, now));
    },
  };
};
