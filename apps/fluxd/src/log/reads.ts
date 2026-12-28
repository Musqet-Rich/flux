import type { Entry, KnownEntry } from '@flux/protocol';
import { entry, entryKinds, ids, stamps } from '@flux/protocol';

import type { Clocks } from './clocks.ts';
import type { LogFile } from './log-file.ts';

// Questions about the queue, the commands and the list of sessions. Each goes by an index, so it
// takes no longer in a large log.

type OfKind<K extends KnownEntry['kind']> = Extract<KnownEntry, { kind: K }>;

type Command = OfKind<'command'>;
type Result = OfKind<'command.result'>;

export interface Reads {
  // The versions in force of the messages that wait or are held, in the order they will run
  // (4-session-life, 3.3).
  queue: (session: string) => OfKind<'queue'>[];
  // `queued` and `active` of a row of the session list. `active`, by this box's clock, is when the
  // last thing happened that the chat shows, or when the session was opened: what the operator
  // marks does not count, nor what the owner tidies up. Nothing if neither is here.
  activity: (session: string) => { queued: number; active: number | undefined };
  // Every command that has no result yet, or only `started`, oldest first, so that those of one log
  // are in order. Only a result takes one off this list: whoever is to act on it answers one that
  // came too late with `expired` (2-messages-versions, 3.2). So those for other boxes are in it too,
  // however old.
  openCommands: () => Command[];
  // The first with this id, which is the one that counts.
  command: (id: string) => Command | undefined;
  // Those that count, oldest first. Also if the command itself is not here (yet).
  results: (id: string) => Result[];
}

const isOf =
  <K extends KnownEntry['kind']>(kind: K) =>
  (one: KnownEntry): one is OfKind<K> =>
    one.kind === kind;

// Those that were damaged on the disk since are left out.
const known = (rows: readonly Record<string, unknown>[]): KnownEntry[] =>
  rows.flatMap((row) => {
    const reading = entry.read(row['text']);
    if (!reading.ok || reading.value.type !== 'entry') return [];
    return entryKinds.understands(reading.value) ? [reading.value] : [];
  });

const queue = ({ sql }: LogFile, session: string): OfKind<'queue'>[] => {
  const first = sql(
    `SELECT term, stamp, log, seq FROM d_facts WHERE key = ? AND counts = 1
     ORDER BY term, stamp, log, seq LIMIT 1`,
  );
  const text = sql('SELECT text FROM entries WHERE log = ? AND seq = ?');
  return sql('SELECT key, log, seq FROM d_in_force WHERE session = ? AND waits = 1')
    .all(session)
    .flatMap(({ key = null, log = null, seq = null }) => {
      const row = first.get(key);
      const at = {
        term: Number(row?.['term']),
        stamp: Number(row?.['stamp']),
        log: String(row?.['log']),
        seq: Number(row?.['seq']),
      };
      return known(text.all(log, seq))
        .filter(isOf('queue'))
        .map((one) => ({ one, at, turn: one.body.mode === 'steer' ? 0 : 1 }));
    })
    .toSorted((a, b) => a.turn - b.turn || stamps.inSession(a.at, b.at))
    .map(({ one }) => one);
};

// Also if this box does not know its kind.
const lastIn = ({ sql }: LogFile, session: string): Entry | undefined => {
  const chat = sql(
    `SELECT text FROM d_facts JOIN entries USING (log, seq)
     WHERE session = ? AND chat = 1 AND counts = 1
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT 1`,
  );
  const created = sql(
    `SELECT text FROM d_in_force JOIN entries USING (log, seq)
     WHERE kind = 'session.created' AND session = ?`,
  );
  return [...chat.all(session), ...created.all(session)]
    .map((row) => entry.read(row['text']))
    .flatMap((reading) => (reading.ok && reading.value.type === 'entry' ? [reading.value] : []))[0];
};

const command = ({ sql }: LogFile, id: string): Command | undefined => {
  const first = sql(
    `SELECT text FROM d_commands JOIN entries USING (log, seq)
     WHERE id = ? ORDER BY stamp, log, seq LIMIT 1`,
  );
  return known(first.all(id)).find(isOf('command'));
};

const results = ({ sql }: LogFile, id: string): Result[] => {
  const all = sql(
    `SELECT text FROM d_about JOIN d_facts USING (log, seq) JOIN entries USING (log, seq)
     WHERE id = ? AND counts = 1 ORDER BY stamp, log, seq`,
  );
  return known(all.all(id)).filter(isOf('command.result'));
};

const openCommands = (file: LogFile): Command[] =>
  file
    .sql('SELECT DISTINCT id FROM d_commands WHERE ended = 0')
    .all()
    .flatMap(({ id }) => command(file, String(id)) ?? [])
    .toSorted(stamps.inSession);

export const reads = (file: LogFile, toOurs: Clocks['toOurs']): Reads => ({
  queue: (session) => queue(file, session),

  activity: (session) => {
    const queued = file
      .sql('SELECT count(*) AS n FROM d_in_force WHERE session = ? AND waits = 1')
      .get(session);
    const last = lastIn(file, session);
    return {
      queued: Number(queued?.['n']),
      active: last && Math.max(0, toOurs(ids.boxOf(last.log), last.time)),
    };
  },

  openCommands: () => openCommands(file),

  command: (id) => command(file, id),

  results: (id) => results(file, id),
});
