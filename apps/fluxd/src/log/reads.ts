import type { Entry, EntryKind, KnownEntry, Report, Requests } from '@flux/protocol';
import { entryKinds, ids, stamps } from '@flux/protocol';
import type { SQLOutputValue } from 'node:sqlite';

import type { Clocks } from './clocks.ts';
import type { Facts } from './facts.ts';
import { holding } from './holding.ts';
import type { LogFile } from './log-file.ts';
import type { Sayings } from './sayings.ts';
import { sayings } from './sayings.ts';
import { sessionPage } from './session-page.ts';
import type { Steps } from './steps.ts';
import { stored } from './stored.ts';

// Questions about the queue, the commands and the list of sessions. Each goes by an index, so it
// takes no longer in a large log.

type OfKind<K extends KnownEntry['kind']> = Extract<KnownEntry, { kind: K }>;

type Page = Requests['session.page'];
type Command = OfKind<'command'>;
type Result = OfKind<'command.result'>;
type TurnEnd = OfKind<'turn.ended'>;

export interface Reads extends Sayings {
  // The versions in force, of one session or of all.
  values: <K extends EntryKind>(kind: K, session?: string) => OfKind<K>[];
  page: (asked: Page['params']) => Page['result'] | 'behind' | 'unknown_place';
  // The versions in force of the messages that wait or are held, in the order they will run
  // (4-session-life, 3.3).
  queue: (session: string) => OfKind<'queue'>[];
  // The orders of a session that are only to be known and that its agent does not have yet, the oldest
  // first. The queue has none of them, as they wait for nothing (6-director, 3.2).
  toKnow: (session: string) => OfKind<'queue'>[];
  // The version in force of one message, whatever came of it.
  queueItem: (session: string, id: string) => OfKind<'queue'> | undefined;
  // The end of every turn of a session, in order. Also one that came too late to count: what it used
  // was used all the same (5-accounts, 3.5).
  turns: (session: string) => TurnEnd[];
  // `queued` and `active` of a row of the session list. `active`, by this box's clock, is when the
  // last thing happened that the chat shows, or when the session was opened: what the operator
  // marks does not count, nor what the owner tidies up. Nothing if neither is here.
  activity: (session: string) => { queued: number; active: number | undefined };
  // The last that the agent wrote in it, as far as it is in the log: of a very long text the end is
  // not.
  lastWords: (session: string) => string | undefined;
  // The last one of a session that counts.
  lastReport: (session: string) => Report | undefined;
  // Every command that has no result yet, or only `started`, oldest first, so that those of one log
  // are in order. Only a result takes one off this list: whoever is to act on it answers one that
  // came too late with `expired` (2-messages-versions, 3.2). So those for other boxes are in it too,
  // however old.
  openCommands: () => Command[];
  // The first with this id, which is the one that counts.
  command: (id: string) => Command | undefined;
  // Those to this session, the newest first. Each is read only when somebody gets that far.
  commandsTo: (session: string) => Iterable<Command>;
  // What this session has asked for in this turn, its last one, oldest first. Its turns say nothing of
  // that, so it goes by when the one before ended.
  askedIn: (session: string, turn: string) => Command[];
  // Those that count, oldest first. Also if the command itself is not here (yet).
  results: (id: string) => Result[];
}

const isOf =
  <K extends KnownEntry['kind']>(kind: K) =>
  (one: KnownEntry): one is OfKind<K> =>
    one.kind === kind;

const known = (rows: readonly Record<string, unknown>[]): KnownEntry[] =>
  rows.map((row) => stored.sound(row)).filter((one) => entryKinds.understands(one));

// SQLite takes the index of both only if it is told once more that `waits` is above 0.
const waiting = {
  queue: 'SELECT key, log, seq FROM d_in_force WHERE session = ? AND waits > 0 AND waits = 1',
  toKnow: 'SELECT key, log, seq FROM d_in_force WHERE session = ? AND waits > 0 AND waits = 2',
};

const queue = (
  { sql }: LogFile,
  session: string,
  which: keyof typeof waiting = 'queue',
): OfKind<'queue'>[] => {
  const first = sql(
    `SELECT term, stamp, log, seq FROM d_facts WHERE key = ? AND counts = 1
     ORDER BY term, stamp, log, seq LIMIT 1`,
  );
  const text = sql('SELECT log, seq, text FROM entries WHERE log = ? AND seq = ?');
  return sql(waiting[which])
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

const queueItem = ({ sql }: LogFile, session: string, id: string): OfKind<'queue'> | undefined => {
  const body = { id, from: '', mode: 'queue', status: 'waiting' } as const;
  const place = { type: 'entry', text: '', log: '', seq: 0, stamp: 0, time: 0 } as const;
  const one = sql(
    'SELECT log, seq, text FROM d_in_force JOIN entries USING (log, seq) WHERE key = ?',
  );
  const key = entryKinds.valueKey({ ...place, kind: 'queue', session, body });
  return known(one.all(key ?? null)).find(isOf('queue'));
};

// Also if this box does not know its kind.
const lastIn = ({ sql }: LogFile, session: string): Entry | undefined => {
  const chat = sql(
    `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq)
     WHERE session = ? AND chat = 1 AND counts = 1
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT 1`,
  );
  const created = sql(
    `SELECT log, seq, text FROM d_in_force JOIN entries USING (log, seq)
     WHERE kind = 'session.created' AND session = ?`,
  );
  return [...chat.all(session), ...created.all(session)].map((row) => stored.sound(row))[0];
};

const command = ({ sql }: LogFile, id: string): Command | undefined => {
  const first = sql(
    `SELECT log, seq, text FROM d_commands JOIN entries USING (log, seq)
     WHERE id = ? ORDER BY stamp, log, seq LIMIT 1`,
  );
  return known(first.all(id)).find(isOf('command'));
};

// Whether that is the command with this id which counts.
const isFirst = (file: LogFile, id: string, at: Record<string, SQLOutputValue>): boolean => {
  const first = command(file, id);
  return first?.log === at['log'] && first?.seq === at['seq'];
};

const placesTo = ({ sql }: LogFile, session: string): Record<string, SQLOutputValue>[] =>
  sql(
    `SELECT log, seq FROM d_about JOIN d_facts USING (log, seq)
     WHERE d_about.session = ? AND result = 0 AND counts = 1
     ORDER BY stamp DESC, log DESC, seq DESC`,
  ).all(session);

const commandsTo = (file: LogFile, run: Steps['run'], session: string): Iterable<Command> => ({
  *[Symbol.iterator](): Generator<Command> {
    for (const { log = null, seq = null } of run(() => placesTo(file, session))) {
      const read = (): Command[] => {
        // A damaged one is out of the facts once it was met.
        const text = file.sql(
          'SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq) WHERE log = ? AND seq = ?',
        );
        return known(text.all(log, seq))
          .filter(isOf('command'))
          .filter(({ body }) => body.to === session && isFirst(file, body.id, { log, seq }));
      };
      yield* run(read);
    }
  },
});

const results = ({ sql }: LogFile, id: string): Result[] => {
  const all = sql(
    `SELECT log, seq, text FROM d_about JOIN d_facts USING (log, seq) JOIN entries USING (log, seq)
     WHERE id = ? AND counts = 1 ORDER BY stamp, log, seq`,
  );
  return known(all.all(id)).filter(isOf('command.result'));
};

const turns = ({ sql }: LogFile, session: string): TurnEnd[] => {
  const all = sql(
    `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq)
     WHERE session = ? AND chat = 1 AND kind = 'turn.ended' ORDER BY term, stamp, log, seq`,
  );
  return known(all.all(session)).filter(isOf('turn.ended'));
};

const openCommands = (file: LogFile): Command[] =>
  file
    .sql('SELECT DISTINCT id FROM d_commands WHERE ended = 0')
    .all()
    .flatMap(({ id }) => command(file, String(id)) ?? [])
    .toSorted(stamps.inSession);

// The end of the turn before this one, or else the start of the session.
const startOf = ({ sql }: LogFile, session: string, turn: string): number => {
  const ends = sql(
    `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq)
     WHERE session = ? AND chat = 1 AND kind = 'turn.ended'
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT 2`,
  );
  const created = sql(
    `SELECT log, seq, text FROM d_in_force JOIN entries USING (log, seq)
     WHERE kind = 'session.created' AND session = ?`,
  );
  const before = known(ends.all(session))
    .filter(isOf('turn.ended'))
    .find(({ body }) => body.turn !== turn);
  return (before ?? known(created.all(session))[0])?.stamp ?? 0;
};

const askedIn = (file: LogFile, session: string, turn: string): Command[] =>
  known(
    file
      .sql(
        `SELECT log, seq, text FROM d_commands JOIN entries USING (log, seq)
         WHERE stamp > ? AND instr(text, ?) > 0 ORDER BY stamp, log, seq`,
      )
      .all(startOf(file, session, turn), session),
  )
    .filter(isOf('command'))
    .filter(({ body }) => body.by === `session:${session}`);

const activity = (
  file: LogFile,
  toOurs: Clocks['toOurs'],
  session: string,
): ReturnType<Reads['activity']> => {
  const queued = file
    .sql('SELECT count(*) AS n FROM d_in_force WHERE session = ? AND waits > 0 AND waits = 1')
    .get(session);
  const last = lastIn(file, session);
  return {
    queued: Number(queued?.['n']),
    active: last && Math.max(0, toOurs(ids.boxOf(last.log), last.time)),
  };
};

const lastWords = ({ sql }: LogFile, session: string): string | undefined => {
  const last = sql(
    `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq)
     WHERE session = ? AND message = 1 AND counts = 1 AND kind = 'msg.agent'
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT 1`,
  );
  return known(last.all(session)).find(isOf('msg.agent'))?.body.text;
};

const lastReport = ({ sql }: LogFile, session: string): Report | undefined => {
  const last = sql(
    `SELECT log, seq, text
     FROM (SELECT log, seq FROM d_in_force WHERE kind = 'report' AND session = ?)
     JOIN d_facts USING (log, seq) JOIN entries USING (log, seq)
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT 1`,
  );
  return known(last.all(session)).find(isOf('report'))?.body;
};

export const reads = (
  file: LogFile,
  { inForce }: Facts,
  toOurs: Clocks['toOurs'],
  run: Steps['run'],
): Reads => ({
  ...sayings(file, holding(file).last, run),
  values: (kind, session) => run(() => inForce(kind, session)).filter(isOf(kind)),
  page: (asked) =>
    run(() =>
      sessionPage(
        file,
        holding(file).last,
        (session) => [...queue(file, session), ...queue(file, session, 'toKnow')],
        asked,
      ),
    ),
  queue: (session) => run(() => queue(file, session)),
  toKnow: (session) => run(() => queue(file, session, 'toKnow')),
  queueItem: (session, id) => run(() => queueItem(file, session, id)),
  turns: (session) => run(() => turns(file, session)),
  activity: (session) => run(() => activity(file, toOurs, session)),
  lastWords: (session) => run(() => lastWords(file, session)),
  lastReport: (session) => run(() => lastReport(file, session)),
  openCommands: () => run(() => openCommands(file)),
  command: (id) => run(() => command(file, id)),
  commandsTo: (session) => commandsTo(file, run, session),
  askedIn: (session, turn) => run(() => askedIn(file, session, turn)),
  results: (id) => run(() => results(file, id)),
});
