import type { Entry, EntryKind, Hole, KnownEntry, Refusal, Requests } from '@flux/protocol';
import { carryOver, entry, entryKinds, ids, limits, stamps } from '@flux/protocol';
import { randomBytes } from 'node:crypto';

import type { CleanUp } from './clean-up.ts';
import { cleanUp } from './clean-up.ts';
import type { Clocks } from './clocks.ts';
import { clocks } from './clocks.ts';
import { damage } from './damage.ts';
import { EntryRefusedError } from './entry-refused-error.ts';
import type { Facts } from './facts.ts';
import { facts } from './facts.ts';
import type { LogFile } from './log-file.ts';
import { logFile } from './log-file.ts';
import { sessionPage } from './session-page.ts';

// The log of this box and its copies of the others' (docs/design, 1-log). Everything here is done
// when the call returns, or not at all.

export interface LogOptions {
  file: string;
  // The id of this box.
  box: string;
  // Of fluxd. After a change of it, what is worked out from the entries is worked out again.
  version: string;
  // Whether this member is, or was, a full box. One of a type that is not known here is not
  // (3-security, 2.1), nor is one without a record. The answer for a member must not change while
  // the store is open without a call of `membersChanged`. Load the members before opening the
  // store: a change for a box that wrote something works everything out again, which takes seconds
  // for a large log, and fluxd answers nobody meanwhile.
  isFull: (box: string) => boolean;
  now?: () => number;
}

export interface Draft {
  kind: EntryKind;
  session?: string;
  term?: number;
  // Of a new version of a value, at least what says which value it is, and the fields that change.
  // The others are taken from the version it replaces. `null` removes one.
  body: object;
  // For a writer that holds the whole value: whether it understands an item of a list in the old
  // version, so that it left it out on purpose. Items it does not understand then stay. Without
  // this, a list replaces the old one as it is.
  understands?: (item: unknown, path: readonly string[]) => boolean;
}

// What became of an entry that came from elsewhere. Only `taken` changed anything. `gap`: it is
// not the next number of its log. `own`: it claims to be of the log that only this fluxd writes,
// so another machine may be running as this box. `not_allowed`: whoever sent it may not bring that
// log.
export type Taken = 'taken' | 'held' | 'gap' | 'own' | 'not_allowed' | Refusal;

type OfKind<K extends EntryKind> = Extract<KnownEntry, { kind: K }>;

export interface LogStore extends Clocks, CleanUp {
  // The log this fluxd writes. A new one each time, so a number is never used twice, whatever
  // backup the file came from (1-log, 3.4).
  //
  // Write `box.info` first. How its logs begin tells which of two logs of a box is the older one,
  // and that entry is never erased.
  log: string;
  // All of these belong together: all are stored, or none.
  append: (drafts: readonly Draft[]) => Entry[];
  // Entries of other logs as they came, and holes. One that is refused does not stop the rest. One
  // that is damaged here is replaced, and counts as `taken`.
  take: (texts: readonly unknown[], isAllowed?: (log: string) => boolean) => Taken[];
  // The highest number held in a log, 0 if none. Everything below it is held too.
  last: (log: string) => number;
  // The highest number up to which nothing is damaged. For copying this is what the box has: it
  // passes on no more, as no box would take what is damaged nor what follows, and asks for the rest.
  whole: (log: string) => number;
  // `whole` of every log this box knows.
  held: () => Record<string, number>;
  // What follows a number in a log, oldest first and holes too: up to 256 KB, and none that is
  // damaged. Nothing if there is no more to give.
  after: (log: string, seq: number) => string[];
  // The versions in force, of one session or of all.
  values: <K extends EntryKind>(kind: K, session?: string) => OfKind<K>[];
  page: (
    asked: Requests['session.page']['params'],
  ) => Requests['session.page']['result'] | 'behind' | 'unknown_place';
  // For the page of this box: entries that make no sense to it, and those it can read no more.
  odd: () => { senseless: number; damaged: number };
  membersChanged: () => void;
  close: () => void;
}

const isOfKind =
  <K extends EntryKind>(kind: K) =>
  (one: KnownEntry): one is OfKind<K> =>
    one.kind === kind;

const lastOf = ({ sql }: LogFile, log: string): number =>
  Number(sql('SELECT max(seq) AS last FROM entries WHERE log = ?').get(log)?.['last'] ?? 0);

const wholeUpTo = (file: LogFile, log: string): number => {
  const damaged = damage(file).first(log);
  return damaged === undefined ? lastOf(file, log) : damaged - 1;
};

const heldIn = (file: LogFile): Record<string, number> => {
  const next = file.sql('SELECT min(log) AS log FROM entries WHERE log > ?');
  const held: [string, number][] = [];
  for (let log = next.get('')?.['log']; typeof log === 'string'; log = next.get(log)?.['log']) {
    // The name may be damaged too, and then no other box would read any of this.
    if (ids.isLog(log)) held.push([log, wholeUpTo(file, log)]);
  }
  return Object.fromEntries(held);
};

const pageAfter = (file: LogFile, log: string, after: number): string[] => {
  const page: string[] = [];
  let size = 0;
  const rows = file.sql('SELECT seq, text FROM entries WHERE log = ? AND seq > ? ORDER BY seq');
  for (const row of rows.iterate(log, after)) {
    const reading = entry.read(row['text']);
    const seq = Number(row['seq']);
    if (!reading.ok || reading.value.log !== log || reading.value.seq !== seq) {
      file.inOneStep(() => {
        damage(file).mark({ log, seq });
      });
      break;
    }
    // None is larger than a page.
    size += Buffer.byteLength(reading.value.text);
    if (size > limits.entry) break;
    page.push(reading.value.text);
  }
  return page;
};

const store = ({ sql }: LogFile, { log, seq, text }: Entry | Hole): void => {
  sql('INSERT INTO entries (log, seq, text) VALUES (?, ?, ?)').run(log, seq, text);
};

// Read back before it is stored: an entry that a reader refuses would stop every other box at that
// number of this log for good.
const makeEntry = (fields: Omit<Entry, 'type' | 'text'>): Entry => {
  const { log, seq, stamp, time, kind, session, term, body } = fields;
  const reading = entry.read(JSON.stringify({ log, seq, stamp, time, kind, session, term, body }));
  if (!reading.ok) throw new EntryRefusedError(kind, reading.refusal);
  if (reading.value.type === 'hole') throw new EntryRefusedError(kind, 'bad_shape');
  return reading.value;
};

// The body to write in place of `first`, with what the version before it has and it lacks.
const carried = (before: unknown, { body, understands }: Draft): unknown =>
  understands === undefined
    ? carryOver.intoChanged(before, body)
    : carryOver.intoNew(before, body, understands);

const write = (file: LogFile, known: Facts, draft: Draft, log: string, time: number): Entry => {
  const { kind, session, term, body } = draft;
  const seq = lastOf(file, log) + 1;
  const stamp = stamps.next(time, known.highestStamp());
  const first = makeEntry({ log, seq, stamp, time, kind, session, term, body });
  // A box writes its own `box.info` afresh (2-messages-versions, 2.1 item 11).
  const before = kind === 'box.info' ? undefined : known.replacedBy(first);
  const whole =
    before === undefined ? first : makeEntry({ ...first, body: carried(before.body, draft) });
  if (!entryKinds.understands(whole)) throw new EntryRefusedError(kind, 'senseless');
  store(file, whole);
  known.add(whole);
  return whole;
};

const take = (
  file: LogFile,
  known: Facts,
  text: unknown,
  ownLog: string,
  isAllowed: (log: string) => boolean,
): Taken | 'healed' => {
  const reading = entry.read(text);
  if (!reading.ok) return reading.refusal;
  const { value } = reading;
  if (!isAllowed(value.log)) return 'not_allowed';
  if (value.log === ownLog) return 'own';
  const last = lastOf(file, value.log);
  if (damage(file).isAt(value)) {
    file
      .sql('UPDATE entries SET text = ? WHERE log = ? AND seq = ?')
      .run(value.text, value.log, value.seq);
    return 'healed';
  }
  if (value.seq <= last) return 'held';
  if (value.seq > last + 1) return 'gap';
  store(file, value);
  if (value.type === 'entry') known.add(value);
  return 'taken';
};

const takeAll = (
  file: LogFile,
  known: Facts,
  version: string,
  takeOne: (text: unknown) => Taken | 'healed',
  texts: readonly unknown[],
): Taken[] =>
  file.inOneStep(() => {
    const taken = texts.map((text) => takeOne(text));
    // So rare that it may take its time: what hangs on an entry in the middle of a log can be a lot.
    if (taken.includes('healed')) known.rebuild(version);
    return taken.map((one) => (one === 'healed' ? 'taken' : one));
  });

export const logStore = (options: LogOptions): LogStore => {
  const { box, version, isFull, now = Date.now } = options;
  const file = logFile(options.file);
  const known = facts(file, box, isFull);
  const log = `${box}.${randomBytes(12).toString('base64url')}`;
  try {
    known.bringUpToDate(version);
  } catch (error) {
    file.db.close();
    throw error;
  }
  const clock = clocks(file, box, now);
  const last = (of: string): number => lastOf(file, of);
  return {
    ...clock,
    ...cleanUp(file, known, clock.toOurs, now, version),
    log,
    append: (drafts) =>
      file.inOneStep(() => drafts.map((draft) => write(file, known, draft, log, now()))),
    take: (texts, isAllowed = () => true) =>
      takeAll(file, known, version, (text) => take(file, known, text, log, isAllowed), texts),
    whole: (of) => wholeUpTo(file, of),
    held: () => heldIn(file),
    after: (of, seq) => pageAfter(file, of, seq),
    last,
    values: (kind, session) => known.inForce(kind, session).filter(isOfKind(kind)),
    page: (asked) => sessionPage(file, last, asked),
    odd: known.odd,
    membersChanged: () => {
      known.bringUpToDate(version);
    },
    close: () => {
      file.db.close();
    },
  };
};
