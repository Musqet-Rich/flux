import type { KnownEntry } from '@flux/protocol';
import { entryKinds, settings, stamps } from '@flux/protocol';

import { commandsTo } from './commands-to.ts';
import type { Facts } from './facts.ts';
import type { LogFile } from './log-file.ts';
import { newest, type NewestKind, type Older } from './newest.ts';
import { openedBySessions } from './opened-by-sessions.ts';
import type { Place } from './place.ts';
import { settingVersions } from './setting-versions.ts';
import type { Steps } from './steps.ts';
import { stored } from './stored.ts';

// What a manager is still to hear of its team, what it heard already, and what was asked of whom
// (6-director, 2 and 3.3).

type OfKind<K extends KnownEntry['kind']> = Extract<KnownEntry, { kind: K }>;

export interface ReportsNotGiven {
  readonly count: number;
  readonly all: () => Iterable<OfKind<'report'>>;
}

export interface OrderNotTold {
  readonly command: OfKind<'command'>;
  readonly result: OfKind<'command.result'>;
}

export interface ManagerReads {
  // The reports of these sessions that no item in the queue of this manager names as given, the oldest
  // first (6-director, 2). Each is read only when somebody gets that far. `nor`: none in the queues of
  // these either.
  reportsNotGiven: (
    manager: string,
    sessions: readonly string[],
    nor?: readonly string[],
  ) => ReportsNotGiven;
  // Every version of the setting that names the Director, the newest first, also those that name none.
  directors: () => OfKind<'setting'>[];
  // The same of any setting, by its name.
  settingVersions: (name: string) => OfKind<'setting'>[];
  // The one of this id that counts, whoever wrote it.
  report: (id: string) => OfKind<'report'> | undefined;
  // Every command to this session that counts, the newest first, whatever came of it. Each few are read
  // only when somebody gets that far, as with `newest`.
  commandsTo: (session: string) => Iterable<OfKind<'command'>>;
  // Those by this manager that came to nothing, with how, and that no item in its queue names, the
  // oldest first (6-director, 2).
  ordersNotTold: (manager: string) => OrderNotTold[];
  // When sessions of this box opened others, by its clock, oldest first. Only those later than `after`.
  openedBySessions: (after: number) => number[];
  // Those of a session that count, the newest first, and of a value only the version in force. Each few
  // are read only when somebody gets that far. `before`: only those older than this one of that session.
  newest: <K extends NewestKind>(kind: K, session: string, before?: Older) => Iterable<OfKind<K>>;
}

const director = settings.writeName({ sort: 'director' });

interface Orders {
  readonly command: (id: string) => OfKind<'command'> | undefined;
  readonly results: (id: string) => readonly OfKind<'command.result'>[];
  // This one.
  readonly box: string;
}

const reportsIn = (rows: readonly Record<string, unknown>[]): OfKind<'report'>[] =>
  rows
    .map((row) => stored.sound(row))
    .filter((one) => entryKinds.understands(one))
    .filter((one) => one.kind === 'report');

const reportsNotGiven = (
  file: LogFile,
  run: Steps['run'],
  places: readonly Place[],
): ReportsNotGiven => {
  const read = ({ log, seq }: Place): OfKind<'report'>[] => {
    // Once it is known to be damaged it has no facts, and is left out.
    const text = file.sql(
      `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq) WHERE log = ? AND seq = ?`,
    );
    return reportsIn(text.all(log, seq));
  };
  return {
    count: places.length,
    *all() {
      for (const place of places) yield* run(() => read(place));
    },
  };
};

const report = ({ sql }: LogFile, id: string): OfKind<'report'> | undefined => {
  const all = sql(
    `SELECT log, seq, text FROM d_in_force JOIN entries USING (log, seq)
     WHERE kind = 'report' AND json_extract(key, '$[2]') = ?`,
  );
  return reportsIn(all.all(id))[0];
};

const ordersNotTold = ({ command, results }: Orders, those: readonly string[]): OrderNotTold[] =>
  those
    .flatMap((id) => {
      const asked = command(id);
      // The first end is the one that counts.
      const ended = results(id).find(({ body }) => body.state !== 'started');
      if (!asked || !ended || ended.body.state === 'done') return [];
      return [{ command: asked, result: ended }];
    })
    .toSorted((a, b) => stamps.inSession(a.command, b.command));

export const managerReads = (
  file: LogFile,
  { notGiven, notTold }: Pick<Facts, 'notGiven' | 'notTold'>,
  run: Steps['run'],
  orders: Orders,
): ManagerReads => ({
  reportsNotGiven: (manager, sessions, nor = []) =>
    reportsNotGiven(
      file,
      run,
      run(() => notGiven([manager, ...nor], sessions)),
    ),
  directors: () => run(() => settingVersions(file, director)),
  settingVersions: (name) => run(() => settingVersions(file, name)),
  report: (id) => run(() => report(file, id)),
  commandsTo: (session) => commandsTo(file, run, orders.command, session),
  ordersNotTold: (manager) => run(() => ordersNotTold(orders, notTold(manager))),
  openedBySessions: (after) => run(() => openedBySessions(file, orders.box, after)),
  newest: (kind, session, before) => newest(file, run, { kind, session, before }),
});
