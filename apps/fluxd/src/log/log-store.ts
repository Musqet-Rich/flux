import type { Entry, EntryKind, KnownEntry, Refusal, Requests } from '@flux/protocol';
import { randomBytes } from 'node:crypto';

import type { CleanUp } from './clean-up.ts';
import { cleanUp } from './clean-up.ts';
import type { Clocks } from './clocks.ts';
import { clocks } from './clocks.ts';
import type { Change, Facts } from './facts.ts';
import { facts } from './facts.ts';
import type { Holding } from './holding.ts';
import { holding } from './holding.ts';
import { logFile } from './log-file.ts';
import type { Reads } from './reads.ts';
import { reads } from './reads.ts';
import { sessionPage } from './session-page.ts';
import { writing } from './writing.ts';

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
  // Names the log, for a test that has to go the same way twice. Never the same name again.
  logName?: () => string;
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

export interface LogStore extends Omit<Clocks, 'met'>, CleanUp, Holding, Reads {
  // The log this fluxd writes. A new one each time, so a number is never used twice, whatever
  // backup the file came from (1-log, 3.4).
  //
  // Write `box.info` first. How its logs begin tells which of two logs of a box is the older one,
  // and that entry is never erased.
  log: string;
  // See `Clocks`.
  met: (box: string, theirs: number) => void;
  // All of these belong together: all are stored, or none.
  append: (drafts: readonly Draft[]) => Entry[];
  // Entries of other logs as they came, and holes. One that is refused does not stop the rest. One
  // that is damaged here is replaced, and counts as `taken`.
  take: (texts: readonly unknown[], isAllowed?: (log: string) => boolean) => Taken[];
  // The versions in force, of one session or of all.
  values: <K extends EntryKind>(kind: K, session?: string) => OfKind<K>[];
  page: (
    asked: Requests['session.page']['params'],
  ) => Requests['session.page']['result'] | 'behind' | 'unknown_place';
  // For the page of this box: entries that make no sense to it, and those it can read no more.
  odd: () => { senseless: number; damaged: number };
  membersChanged: () => void;
  // Calls after each step that changed something, once it is stored, with what may read differently
  // now: also what came by copying. It may name more than has changed. A listener must not throw, or
  // whoever wrote takes the step for undone. If one of them writes, the others hear of that before
  // they hear of the step it answers. Gives what ends it.
  watch: (listener: (change: Change) => void) => () => void;
  close: () => void;
}

const isOfKind =
  <K extends EntryKind>(kind: K) =>
  (one: KnownEntry): one is OfKind<K> =>
    one.kind === kind;

interface Watch {
  // Runs a step and tells of it.
  telling: <T>(step: () => T) => T;
  add: LogStore['watch'];
}

const watch = (known: Facts): Watch => {
  const listeners = new Set<(change: Change) => void>();
  return {
    telling: (step) => {
      const result = step();
      const change = known.changes();
      if (change.sessions.size + change.kinds.size > 0) {
        for (const listener of listeners) listener(change);
      }
      return result;
    },
    add: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

const randomName = (): string => randomBytes(12).toString('base64url');

export const logStore = (options: LogOptions): LogStore => {
  const { box, version, isFull, now = Date.now, logName = randomName } = options;
  const file = logFile(options.file);
  const known = facts(file, box, isFull);
  const log = `${box}.${logName()}`;
  try {
    known.bringUpToDate(version);
    // Nobody listens yet.
    known.changes();
  } catch (error) {
    file.db.close();
    throw error;
  }
  const clock = clocks(file, box, now);
  const holds = holding(file);
  const read = reads(file, clock.toOurs);
  const clean = cleanUp(file, known, clock.toOurs, now, version);
  const { append, take } = writing({ file, known, log, version, now });
  const { telling, add } = watch(known);
  return {
    ...clock,
    ...holds,
    ...read,
    log,
    met: (other, theirs) => {
      telling(() => {
        if (clock.met(other, theirs)) known.clockChanged(other);
      });
    },
    append: (drafts) => telling(() => append(drafts)),
    take: (texts, isAllowed) => telling(() => take(texts, isAllowed)),
    toErase: clean.toErase,
    erase: (session) => telling(() => clean.erase(session)),
    keepSessionsOnly: () => {
      telling(clean.keepSessionsOnly);
    },
    values: (kind, session) => known.inForce(kind, session).filter(isOfKind(kind)),
    page: (asked) => sessionPage(file, holds.last, read.queue, asked),
    odd: known.odd,
    membersChanged: () => {
      telling(() => {
        known.bringUpToDate(version);
      });
    },
    watch: add,
    close: () => {
      file.db.close();
    },
  };
};
