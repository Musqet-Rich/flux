import type { KnownEntry } from '@flux/protocol';
import { entry, entryKinds, ids, stamps } from '@flux/protocol';

import type { Clocks } from './clocks.ts';
import type { LogFile } from './log-file.ts';

// Questions about the queue, the commands and the list of sessions. Each goes by an index, so it
// takes no longer in a large log.

type OfKind<K extends KnownEntry['kind']> = Extract<KnownEntry, { kind: K }>;

export interface CommandRead {
  // The first with its id, which is the one that counts. Whether it is for this box, and may be
  // done, is for the caller (2-messages-versions, 3.2).
  command: OfKind<'command'>;
  // Those that count, oldest first.
  results: OfKind<'command.result'>[];
}

export interface Reads {
  // The versions in force of the messages that wait or are held, in the order they will run
  // (4-session-life, 3.3).
  queue: (session: string) => OfKind<'queue'>[];
  // `queued` and `active` of a row of the session list. `active`, by this box's clock, is when the
  // last thing happened that the chat shows, or when the session was opened: what the operator
  // marks does not count, nor what the owner tidies up. Nothing if neither is here.
  activity: (session: string) => { queued: number; active: number | undefined };
  // Every command of any box without an end, oldest first, so that those of one log are in order:
  // not started and still in time, or started, however long ago.
  openCommands: () => CommandRead[];
  // Nothing if no command with this id is here.
  command: (id: string) => CommandRead | undefined;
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

const lastIn = ({ sql }: LogFile, session: string): KnownEntry | undefined => {
  const chat = sql(
    `SELECT text FROM d_facts JOIN entries USING (log, seq)
     WHERE session = ? AND chat = 1 AND counts = 1
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT 1`,
  );
  const created = sql(
    `SELECT text FROM d_in_force JOIN entries USING (log, seq)
     WHERE kind = 'session.created' AND session = ?`,
  );
  return known([...chat.all(session), ...created.all(session)])[0];
};

const read = ({ sql }: LogFile, id: string): CommandRead | undefined => {
  const commands = sql(
    `SELECT text FROM d_commands JOIN entries USING (log, seq)
     WHERE id = ? ORDER BY stamp, log, seq LIMIT 1`,
  );
  const results = sql(
    `SELECT text FROM d_about JOIN d_facts USING (log, seq) JOIN entries USING (log, seq)
     WHERE id = ? AND counts = 1 ORDER BY stamp, log, seq`,
  );
  const [first] = known(commands.all(id));
  return first?.kind === 'command'
    ? { command: first, results: known(results.all(id)).filter(isOf('command.result')) }
    : undefined;
};

const openCommands = (
  file: LogFile,
  toOurs: Clocks['toOurs'],
  now: () => number,
): CommandRead[] => {
  // A clock may be behind this one, and then so is the time it wrote.
  const behind = file.sql('SELECT min(ahead) AS ahead FROM clocks').get()?.['ahead'];
  const isInTime = ({ log, body }: OfKind<'command'>): boolean =>
    toOurs(ids.boxOf(log), body.until) >= now();
  return file
    .sql(
      `SELECT id FROM (
         SELECT id FROM d_commands WHERE until >= ?
         UNION SELECT id FROM d_about WHERE result = 1 AND ended = 0
       ) AS one WHERE NOT EXISTS (
         SELECT 1 FROM d_about JOIN d_facts USING (log, seq)
         WHERE id = one.id AND ended = 1 AND counts = 1
       )`,
    )
    .all(now() + Math.min(0, Number(behind ?? 0)))
    .flatMap(({ id }) => read(file, String(id)) ?? [])
    .filter(({ command, results }) => results.length > 0 || isInTime(command))
    .toSorted((a, b) => stamps.inSession(a.command, b.command));
};

export const reads = (file: LogFile, toOurs: Clocks['toOurs'], now: () => number): Reads => ({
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

  openCommands: () => openCommands(file, toOurs, now),

  command: (id) => read(file, id),
});
