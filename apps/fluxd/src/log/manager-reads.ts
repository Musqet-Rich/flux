import type { Entry, KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import { namedReports, type Place } from './named-reports.ts';
import type { Steps } from './steps.ts';
import { stored } from './stored.ts';

// What a manager is still to hear of its team, and what was asked of whom (6-director, 2 and 3.3).

type OfKind<K extends KnownEntry['kind']> = Extract<KnownEntry, { kind: K }>;
type Command = OfKind<'command'>;

export interface ReportsNotGiven {
  readonly count: number;
  readonly all: () => Iterable<OfKind<'report'>>;
}

export interface ManagerReads {
  // The reports of these sessions that no item in the queue of this manager names as given, the oldest
  // first (6-director, 2). Each is read only when somebody gets that far.
  reportsNotGiven: (manager: string, sessions: readonly string[]) => ReportsNotGiven;
  // Those to this session, the newest first. Each is read only when somebody gets that far.
  commandsTo: (session: string) => Iterable<Command>;
}

// Nothing if it is known to be damaged: then it has no facts.
const entryAt = ({ sql }: LogFile, { log, seq }: Place): KnownEntry[] =>
  sql('SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq) WHERE log = ? AND seq = ?')
    .all(log, seq)
    .map((row): Entry => stored.sound(row))
    .filter((one) => entryKinds.understands(one));

const reportsNotGiven = (
  file: LogFile,
  run: Steps['run'],
  manager: string,
  sessions: readonly string[],
): ReportsNotGiven => {
  const places = run(() => namedReports(file).waiting(manager, sessions));
  return {
    count: places.length,
    *all() {
      for (const place of places) {
        yield* run(() => entryAt(file, place)).filter((one) => one.kind === 'report');
      }
    },
  };
};

const placesTo = ({ sql }: LogFile, session: string): Place[] =>
  sql(
    `SELECT log, seq FROM d_about JOIN d_facts USING (log, seq)
     WHERE d_about.session = ? AND result = 0 AND counts = 1
     ORDER BY stamp DESC, log DESC, seq DESC`,
  )
    .all(session)
    .map((row) => ({ log: String(row['log']), seq: Number(row['seq']) }));

// `first`: the one of an id that counts.
const commandsTo = (
  file: LogFile,
  run: Steps['run'],
  first: (id: string) => Command | undefined,
  session: string,
): Iterable<Command> => ({
  *[Symbol.iterator](): Generator<Command> {
    for (const place of run(() => placesTo(file, session))) {
      const [one] = run(() => entryAt(file, place));
      if (one?.kind !== 'command' || one.body.to !== session) continue;
      const counts = run(() => first(one.body.id));
      if (counts?.log === one.log && counts.seq === one.seq) yield one;
    }
  },
});

export const managerReads = (
  file: LogFile,
  run: Steps['run'],
  first: (id: string) => Command | undefined,
): ManagerReads => ({
  reportsNotGiven: (manager, sessions) => reportsNotGiven(file, run, manager, sessions),
  commandsTo: (session) => commandsTo(file, run, first, session),
});
