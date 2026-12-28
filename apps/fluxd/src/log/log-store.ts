import type { Entry, EntryKind, Hole, KnownEntry, Refusal, Requests } from '@flux/protocol';
import { carryOver, entry, entryKinds, stamps } from '@flux/protocol';
import { randomBytes } from 'node:crypto';

import type { Clocks } from './clocks.ts';
import { clocks } from './clocks.ts';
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
  // the store is open without a call of `membersChanged`. Load the members before opening the store:
  // a change for a box that wrote something works everything out again, which takes seconds for a
  // large log, and fluxd answers nobody meanwhile.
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
// so another machine may be running as this box.
export type Taken = 'taken' | 'held' | 'gap' | 'own' | Refusal;

type OfKind<K extends EntryKind> = Extract<KnownEntry, { kind: K }>;

export interface LogStore extends Clocks {
  // The log this fluxd writes. A new one each time, so a number is never used twice, whatever
  // backup the file came from (1-log, 3.4).
  log: string;
  // All of these belong together: all are stored, or none.
  append: (drafts: readonly Draft[]) => Entry[];
  // Entries of other logs as they came, and holes. One that is refused does not stop the rest.
  take: (texts: readonly unknown[]) => Taken[];
  // The highest number held in a log, 0 if none. Everything below it is held too.
  last: (log: string) => number;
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

const take = (file: LogFile, known: Facts, ownLog: string, text: unknown): Taken => {
  const reading = entry.read(text);
  if (!reading.ok) return reading.refusal;
  const { value } = reading;
  if (value.log === ownLog) return 'own';
  const last = lastOf(file, value.log);
  if (value.seq <= last) return 'held';
  if (value.seq > last + 1) return 'gap';
  store(file, value);
  if (value.type === 'entry') known.add(value);
  return 'taken';
};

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
  const last = (of: string): number => lastOf(file, of);
  return {
    ...clocks(file, box, now),
    log,
    append: (drafts) =>
      file.inOneStep(() => drafts.map((draft) => write(file, known, draft, log, now()))),
    take: (texts) => file.inOneStep(() => texts.map((text) => take(file, known, log, text))),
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
