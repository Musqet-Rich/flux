import type { KnownEntry } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogFile } from './log-file.ts';

type OwnerEntry = Extract<KnownEntry, { kind: 'session.owner' }>;

// Who owned a session in each term, and up to where what they wrote counts (4-session-life, 2.4).
export interface Owners {
  add: (entry: OwnerEntry) => void;
  // The highest number in `log` that counts of what is written there under this term, for the kinds
  // that only the owner may write. 0 if nothing does. `stamp` is one in that log, for the case that
  // it is the first there and not stored yet.
  countsUpTo: (session: string, term: number, log: string, stamp: number) => number;
  // Sessions of which an owner was cut off in this log.
  cutOffIn: (log: string) => string[];
}

const everything = Number.MAX_SAFE_INTEGER;

// The stamp a log began with, as far as its entries are still there. `d_facts` has no holes.
const beginning = ({ sql }: LogFile, log: string): number | undefined => {
  const row = sql('SELECT stamp FROM d_facts WHERE log = ? ORDER BY seq LIMIT 1').get(log);
  return row === undefined ? undefined : Number(row['stamp']);
};

const ownerIn = ({ sql }: LogFile, session: string, term: number): string | undefined => {
  // Term 1 is `session.created`, and the id of the session says where that was.
  if (term === 1) return ids.boxOf(session);
  const row = sql(
    `SELECT box FROM d_owners WHERE session = ? AND term = ?
     ORDER BY stamp DESC, log DESC, seq DESC LIMIT 1`,
  ).get(session, term);
  return row === undefined ? undefined : String(row['box']);
};

export const owners = (file: LogFile): Owners => ({
  add: ({ session = '', term = 0, stamp, log, seq, body }) => {
    file
      .sql('INSERT INTO d_owners VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(session, term, stamp, log, seq, body.box, body.position.log, body.position.seq);
  },

  countsUpTo: (session, term, log, stamp) => {
    const writer = ids.boxOf(log);
    if (ownerIn(file, session, term) !== writer) return 0;
    const next = file
      .sql(
        `SELECT stamp, cut_log, cut_seq FROM d_owners WHERE session = ? AND term > ?
         ORDER BY term, stamp DESC, log DESC, seq DESC LIMIT 1`,
      )
      .get(session, term);
    if (next === undefined) return everything;
    const cut = String(next['cut_log']);
    if (cut === log) return Number(next['cut_seq']);
    // The entry of a term between the two has not come yet, and that one will say.
    if (ids.boxOf(cut) !== writer) return everything;
    // Logs of one box do not overlap, so the first stamp says which was opened later. If the log
    // is not here yet, or all of it is gone, the change of owner stands in: its writer had read
    // that log, so its stamp is higher.
    const limit = beginning(file, cut) ?? Number(next['stamp']);
    return (beginning(file, log) ?? stamp) > limit ? 0 : everything;
  },

  cutOffIn: (log) =>
    file
      .sql('SELECT DISTINCT session FROM d_owners WHERE cut_log = ?')
      .all(log)
      .map((row) => String(row['session'])),
});
