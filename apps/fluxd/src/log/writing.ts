import type { Entry, Hole } from '@flux/protocol';
import { carryOver, entry, entryKinds, stamps } from '@flux/protocol';

import { damage } from './damage.ts';
import { EntryRefusedError } from './entry-refused-error.ts';
import type { Facts } from './facts.ts';
import { holding } from './holding.ts';
import type { Intake } from './intake.ts';
import { intake } from './intake.ts';
import type { LogFile } from './log-file.ts';
import type { Draft, LogStore, Taken } from './log-store.ts';

// How entries get into the log: those this box writes, and those of others as they came.

interface Place {
  file: LogFile;
  known: Facts;
  // The log this fluxd writes.
  log: string;
  version: string;
  now: () => number;
}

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

const write = ({ file, known, log, now }: Place, draft: Draft, above: number): Entry => {
  const { kind, session, term, body } = draft;
  const time = now();
  const seq = holding(file).last(log) + 1;
  const stamp = stamps.next(time, Math.max(above, known.highestStamp()));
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

// Who brings entries, and what of it may be stored.
interface Bringer {
  isAllowed: (log: string) => boolean;
  // Only of what is new here.
  admits: (size: number, isNewLog: boolean) => boolean;
}

const bringer = (
  { admits }: Intake,
  isAllowed: Bringer['isAllowed'],
  from: string | undefined,
): Bringer => ({
  isAllowed,
  admits: (size, isNewLog) => from === undefined || admits(from, size, isNewLog),
});

const take = (
  { file, known, log: ownLog }: Place,
  text: unknown,
  { isAllowed, admits }: Bringer,
): Taken | 'healed' => {
  const reading = entry.read(text);
  if (!reading.ok) return reading.refusal;
  const { value } = reading;
  if (!isAllowed(value.log)) return 'not_allowed';
  if (damage(file).isAt(value)) {
    file
      .sql('UPDATE entries SET text = ? WHERE log = ? AND seq = ?')
      .run(value.text, value.log, value.seq);
    known.mended(value);
    return 'healed';
  }
  if (value.log === ownLog) return 'own';
  const last = holding(file).last(value.log);
  if (value.seq <= last) return 'held';
  if (value.seq > last + 1) return 'gap';
  if (!admits(Buffer.byteLength(value.text), last === 0)) return 'over';
  store(file, value);
  if (value.type === 'entry') known.add(value);
  return 'taken';
};

const takeAll = (
  { file, known, version }: Place,
  takeOne: (text: unknown) => Taken | 'healed',
  texts: readonly unknown[],
): Taken[] =>
  file.inOneStep(() => {
    const taken = texts.map((text) => takeOne(text));
    // So rare that it may take its time: what hangs on an entry in the middle of a log can be a lot.
    if (taken.includes('healed')) known.rebuild(version);
    return taken.map((one) => (one === 'healed' ? 'taken' : one));
  });

export const writing = (place: Place): Pick<LogStore, 'append' | 'take' | 'overToday'> => {
  const { file, now } = place;
  const brought = intake(file, now);
  // The stamp of the last entry this fluxd wrote. It may be damaged since, and others have it.
  let highest = 0;
  return {
    append: (drafts) => {
      const written = file.inOneStep(() => drafts.map((draft) => write(place, draft, highest)));
      highest = written.at(-1)?.stamp ?? highest;
      return written;
    },
    take: (texts, isAllowed = () => true, from) => {
      const by = bringer(brought, isAllowed, from);
      return takeAll(place, (text) => take(place, text, by), texts);
    },
    overToday: brought.overToday,
  };
};
