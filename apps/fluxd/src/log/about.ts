import type { KnownEntry } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import { type NamedOrders, namedOrders } from './named-orders.ts';
import { type NamedReports, namedReports } from './named-reports.ts';
import type { Place } from './place.ts';
import type { Chosen } from './versions.ts';

export type { Place };

// Which commands and results are about a session. They are not of it, and a message or a title in
// one has to go with it all the same (1-log, 3.7). It also keeps which reports and orders an
// entry names.
export interface About {
  // `key`: the value that the entry is a version of.
  add: (entry: KnownEntry, key: string | null) => void;
  // Gives the id of the command, if there was something.
  forget: (place: Place) => string | undefined;
  // Commands to the session, that take it over or that opened it, and their results. Not the result
  // that says which session a command opened: it has no words, and a copy of that command which
  // comes later is known by it.
  of: (session: string) => Place[];
  // To be called when the version in force of a value may be another, and when all is worked out anew.
  chosen: (one: Chosen) => void;
  clear: () => void;
  // See `namedReports` and `namedOrders`.
  notGiven: NamedReports['waiting'];
  notTold: NamedOrders['waiting'];
}

const textIn = (record: unknown, name: string): string | null => {
  if (typeof record !== 'object' || record === null) return null;
  const value: unknown = Object.entries(record).find(([key]) => key === name)?.[1];
  return typeof value === 'string' ? value : null;
};

const sessionOf = (entry: KnownEntry): string | null => {
  if (entry.kind === 'command') {
    const { to, args } = entry.body;
    return ids.isSession(to) ? to : textIn(args, 'session');
  }
  return entry.kind === 'command.result' ? textIn(entry.body.answer, 'session') : null;
};

// See `ended` in `factTables`.
const endOf = { started: 0, done: 1, refused: 2, failed: 2 } as const;

const commandsAbout = ({ sql }: LogFile): Pick<About, 'add' | 'forget' | 'of'> => ({
  add: (entry) => {
    if (entry.kind !== 'command' && entry.kind !== 'command.result') return;
    const isResult = entry.kind === 'command.result';
    sql('INSERT INTO d_about VALUES (?, ?, ?, ?, ?, ?)').run(
      entry.log,
      entry.seq,
      entry.body.id,
      sessionOf(entry),
      isResult ? 1 : 0,
      entry.kind === 'command.result' ? endOf[entry.body.state] : 0,
    );
  },

  forget: ({ log, seq }) => {
    const row = sql('DELETE FROM d_about WHERE log = ? AND seq = ? RETURNING id').get(log, seq);
    return row === undefined ? undefined : String(row['id']);
  },

  // What else goes with a command or a result is only found by one that counts, or a limited member
  // could have the commands of others erased.
  of: (session) =>
    sql(
      `SELECT log, seq FROM d_about WHERE session = ?1 AND result = 0
       UNION
       SELECT log, seq FROM d_about WHERE (result = 0 OR session IS NOT ?1) AND id IN (
         SELECT id FROM d_about JOIN d_facts USING (log, seq)
         WHERE d_about.session = ?1 AND counts = 1
       )`,
    )
      .all(session)
      .map((row) => ({ log: String(row['log']), seq: Number(row['seq']) })),
});

export const about = (file: LogFile): About => {
  const commands = commandsAbout(file);
  const reports = namedReports(file);
  const orders = namedOrders(file);
  return {
    ...commands,
    add: (entry, key) => {
      commands.add(entry, key);
      reports.add(entry, key);
      orders.add(entry);
    },
    forget: (place) => {
      reports.forget(place);
      orders.clear();
      return commands.forget(place);
    },
    chosen: (one) => {
      reports.chosen(one);
      orders.chosen(one);
    },
    clear: () => {
      reports.clear();
      orders.clear();
    },
    notGiven: reports.waiting,
    notTold: orders.waiting,
  };
};
