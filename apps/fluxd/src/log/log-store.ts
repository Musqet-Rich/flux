import type { Entry, EntryKind, Refusal } from '@flux/protocol';
import { randomBytes } from 'node:crypto';

import type { CleanUp } from './clean-up.ts';
import { cleanUp } from './clean-up.ts';
import type { Clocks } from './clocks.ts';
import { clocks } from './clocks.ts';
import type { Change, Facts } from './facts.ts';
import { facts } from './facts.ts';
import type { Holding } from './holding.ts';
import { holding } from './holding.ts';
import type { Use } from './mend.ts';
import { mend } from './mend.ts';
import type { Reads } from './reads.ts';
import { reads } from './reads.ts';
import type { Steps } from './steps.ts';
import { steps } from './steps.ts';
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
  // Says a sentence to the operator, while the store opens.
  say?: (sentence: string) => void;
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
// `over`: the limited member that brings it has brought all it may today. It is to be asked again on
// another day.
export type Taken = 'taken' | 'held' | 'gap' | 'own' | 'not_allowed' | 'over' | Refusal;

// Which limit a member has come to. `logs`: no new log of it is taken, and the known ones go on.
// `bytes`: nothing is.
export type Over = 'logs' | 'bytes';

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
  // that is damaged here is replaced, and counts as `taken`. `from` is the limited member that brings
  // them, and only then are they counted: what a full box passes on is not, or one that was away for
  // long would wait for days.
  take: (texts: readonly unknown[], isAllowed?: (log: string) => boolean, from?: string) => Taken[];
  // The limit that this limited member has come to today, once something was refused for it.
  overToday: (box: string) => Over | undefined;
  // For the page of this box: entries that make no sense to it, those it can read no more, and those
  // that were lost for good that way.
  odd: Facts['odd'];
  // The files of this log that the disk had damaged. What could still be read of them is in this
  // log, and the other boxes give the rest. For the operator to know, who may delete them; Flux never
  // does. Side files are named too, as text of chats may stand in them.
  putAside: readonly string[];
  membersChanged: () => void;
  // Calls after each step that changed something, once it is stored, with what may read differently
  // now: also what came by copying. It may name more than has changed. A listener must not throw, or
  // whoever wrote takes the step for undone. If one of them writes, the others hear of that before
  // they hear of the step it answers. Gives what ends it.
  watch: (listener: (change: Change) => void) => () => void;
  // See `Steps`.
  timesChanged: Steps['timesChanged'];
  close: () => void;
}

const randomName = (): string => randomBytes(12).toString('base64url');

const workedOut =
  ({ box, version, isFull }: LogOptions): Use<Facts> =>
  (file) => {
    const known = facts(file, box, isFull);
    known.bringUpToDate(version);
    // Nobody listens yet.
    known.changes();
    // So that a number that is too large is met here, where it can be mended, and not at every use.
    file.sql('SELECT ahead FROM clocks').all();
    // Takes 35 ms for a million entries.
    file.sql('SELECT max(seq) FROM entries').all();
    return known;
  };

export const logStore = (options: LogOptions): LogStore => {
  const { box, version, now = Date.now, logName = randomName } = options;
  const {
    file,
    used: known,
    aside,
  } = mend(options.file, options.say ?? (() => {}), workedOut(options));
  const log = `${box}.${logName()}`;
  const clock = clocks(file, box, now);
  const holds = holding(file);
  const { run, watch, timesChanged } = steps(known, version);
  const clean = cleanUp(file, known, clock.toOurs, { box, version, now });
  const { append, take, overToday } = writing({ file, known, log, version, now });
  return {
    ...clock,
    ...holds,
    after: (of, seq) => run(() => holds.after(of, seq)),
    shown: (of, seq, upTo) => run(() => holds.shown(of, seq, upTo)),
    ...reads(file, known, clock.toOurs, run, box),
    log,
    met: (other, theirs) => {
      run(() => {
        if (clock.met(other, theirs)) known.clockChanged(other);
      });
    },
    append: (drafts) => run(() => append(drafts)),
    take: (texts, isAllowed, from) => run(() => take(texts, isAllowed, from)),
    overToday,
    toErase: () => run(clean.toErase),
    erase: (session) => run(() => clean.erase(session)),
    histories: (session) => run(() => clean.histories(session)),
    keepSessionsOnly: () => {
      run(clean.keepSessionsOnly);
    },
    odd: known.odd,
    putAside: aside,
    membersChanged: () => {
      run(() => {
        known.bringUpToDate(version);
      });
    },
    watch,
    timesChanged,
    close: () => {
      file.db.close();
    },
  };
};
