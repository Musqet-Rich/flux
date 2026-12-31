import type { Entry, EntryKind, KnownEntry, Report, Requests } from '@flux/protocol';
import { entryKinds, ids, queueOrder, stamps } from '@flux/protocol';

import type { Clocks } from './clocks.ts';
import type { Facts } from './facts.ts';
import { holding } from './holding.ts';
import type { LogFile } from './log-file.ts';
import { type ManagerReads, managerReads } from './manager-reads.ts';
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

export interface Reads extends Sayings, ManagerReads {
  // The versions in force, of one session or of all.
  values: <K extends EntryKind>(kind: K, session?: string) => OfKind<K>[];
  page: (asked: Page['params']) => Page['result'] | 'behind' | 'unknown_place';
  // The versions in force of the messages that wait or are held, in the order they will run
  // (`queueOrder`).
  queue: (session: string) => OfKind<'queue'>[];
  // The orders of a session that are only to be known and that its agent does not have yet, the oldest
  // first. The queue has none of them, as they wait for nothing (6-director, 3.2).
  toKnow: (session: string) => OfKind<'queue'>[];
  // The version in force of one message, whatever came of it.
  queueItem: (session: string, id: string) => OfKind<'queue'> | undefined;
  // The end of every turn of a session, in order. Also one that came too late to count: what it used
  // was used all the same (5-accounts, 3.5).
  // `most`: only the last ones, at most so many.
  turns: (session: string, most?: number) => TurnEnd[];
  // `queued` and `active` of a row of the session list. `active`, by this box's clock, is when the
  // last thing happened that the chat shows, or when the session was opened: what the operator
  // marks does not count, nor what the owner tidies up. Nothing if neither is here.
  activity: (session: string) => { queued: number; active: number | undefined };
  // The last that the agent wrote in it, as far as it is in the log: of a very long text the end is
  // not. `turn`: the last in that one, unless a great many came after it.
  lastWords: (session: string, turn?: string) => string | undefined;
  // The last one of a session that counts, and the last ones, the newest first.
  lastReport: (session: string) => Report | undefined;
  lastReports: (session: string, most: number) => Report[];
  // Every command that has no result yet, or only `started`, oldest first, so that those of one log
  // are in order. Only a result takes one off this list: whoever is to act on it answers one that
  // came too late with `expired` (2-messages-versions, 3.2). So those for other boxes are in it too,
  // however old.
  openCommands: () => Command[];
  // The first with this id, which is the one that counts.
  command: (id: string) => Command | undefined;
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
  const all = sql(waiting[which])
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
        .map((one) => ({ one, at }));
    })
    .toSorted((a, b) => stamps.inSession(a.at, b.at))
    .map(({ one }) => one);
  return which === 'queue' ? queueOrder(all, ({ body }) => body) : all;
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

const results = ({ sql }: LogFile, id: string): Result[] => {
  const all = sql(
    `SELECT log, seq, text FROM d_about JOIN d_facts USING (log, seq) JOIN entries USING (log, seq)
     WHERE id = ? AND counts = 1 ORDER BY stamp, log, seq`,
  );
  return known(all.all(id)).filter(isOf('command.result'));
};

const turns = ({ sql }: LogFile, session: string, most = -1): TurnEnd[] => {
  const all = sql(
    `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq)
     WHERE session = ? AND chat = 1 AND kind = 'turn.ended'
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT ?`,
  );
  return known(all.all(session, most)).filter(isOf('turn.ended')).toReversed();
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

// Those of a turn are looked for among so many.
const mostWords = 100;

const lastWords = ({ sql }: LogFile, session: string, turn?: string): string | undefined => {
  const last = sql(
    `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq)
     WHERE session = ? AND message = 1 AND counts = 1 AND kind = 'msg.agent'
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT ?`,
  );
  const among = (most: number): OfKind<'msg.agent'> | undefined =>
    known(last.all(session, most))
      .filter(isOf('msg.agent'))
      .find(({ body }) => turn === undefined || body.turn === turn);
  return (among(1) ?? (turn === undefined ? undefined : among(mostWords)))?.body.text;
};

const lastReports = ({ sql }: LogFile, session: string, most: number): Report[] => {
  const last = sql(
    `SELECT log, seq, text
     FROM (SELECT log, seq FROM d_in_force WHERE kind = 'report' AND session = ?)
     JOIN d_facts USING (log, seq) JOIN entries USING (log, seq)
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT ?`,
  );
  return known(last.all(session, most))
    .filter(isOf('report'))
    .map(({ body }) => body);
};

export const reads = (
  file: LogFile,
  its: Facts,
  toOurs: Clocks['toOurs'],
  run: Steps['run'],
  box: string,
): Reads => ({
  ...sayings(file, holding(file).last, run),
  ...managerReads(file, its, run, {
    command: (id) => command(file, id),
    results: (id) => results(file, id),
    box,
  }),
  values: (kind, session) => run(() => its.inForce(kind, session)).filter(isOf(kind)),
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
  turns: (session, most) => run(() => turns(file, session, most)),
  activity: (session) => run(() => activity(file, toOurs, session)),
  lastWords: (session, turn) => run(() => lastWords(file, session, turn)),
  lastReport: (session) => run(() => lastReports(file, session, 1))[0],
  lastReports: (session, most) => run(() => lastReports(file, session, most)),
  openCommands: () => run(() => openCommands(file)),
  command: (id) => run(() => command(file, id)),
  askedIn: (session, turn) => run(() => askedIn(file, session, turn)),
  results: (id) => run(() => results(file, id)),
});
