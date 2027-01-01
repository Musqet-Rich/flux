import type { Entry, KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { Place } from './about.ts';
import { itemKey } from './item-key.ts';
import type { LogFile } from './log-file.ts';
import { type MessageEntry, messageAt } from './message-at.ts';
import type { Steps } from './steps.ts';
import { stored } from './stored.ts';

// What can be searched for (1-log, 2.4): what sessions are called, and the words of the operator and
// the agents in them.

export interface Said {
  place: Place;
  session: string;
  by: 'operator' | 'agent' | 'title';
  text: string;
  stamp: number;
  // By the clock of the box that wrote it.
  time: number;
}

export interface SaidAfter {
  said: Said[];
  // Up to this number the log was looked through.
  upTo: number;
}

export interface Sayings {
  // What follows a number in a log, whether or not it counts, up to about 16 KB of text. In small
  // steps, as a log can have many entries with no words in them.
  saidAfter: (log: string, seq: number) => SaidAfter;
  // Nothing if there are no words at this place, or no longer.
  saidAt: (place: Place) => Said | undefined;
  // The same for one that a page of its session shows, or that says what a session is called now.
  // Nothing also for what a limited member had no business to write, and for a message that came back
  // to the queue after the agent had it: the chat shows it only where it was given last.
  shownAt: (place: Place) => Said | undefined;
  // What an agent, the operator, another session or Flux said at this place, if that is in this session.
  messageAt: (session: string, place: Place) => MessageEntry | undefined;
}

const entriesAtOnce = 2000;
const textAtOnce = 16_384;

const wordsOf = (one: KnownEntry): Pick<Said, 'by' | 'text'> | undefined => {
  if (one.kind === 'msg.agent') return { by: 'agent', text: one.body.text };
  if (one.kind === 'msg.user') {
    return one.body.from === 'operator' ? { by: 'operator', text: one.body.text } : undefined;
  }
  if (one.kind === 'session.created') return { by: 'title', text: one.body.title };
  if (one.kind !== 'session.mark' || one.body.name !== 'title') return undefined;
  return { by: 'title', text: one.body.value ?? '' };
};

const read = (one: Entry | undefined): Said | undefined => {
  if (one === undefined || !entryKinds.understands(one) || one.session === undefined)
    return undefined;
  const words = wordsOf(one);
  if (words === undefined || words.text === '') return undefined;
  const { log, seq, session, stamp, time } = one;
  return { place: { log, seq }, session, stamp, time, ...words };
};

const kinds = "f.kind IN ('msg.user', 'msg.agent', 'session.created', 'session.mark')";
const from = `SELECT log, seq, text FROM d_facts AS f JOIN entries USING (log, seq) WHERE ${kinds}`;

const saidAfter = ({ sql }: LogFile, last: number, log: string, seq: number): SaidAfter => {
  const end = Math.min(last, seq + entriesAtOnce);
  const said: Said[] = [];
  let size = 0;
  const rows = sql(`${from} AND f.log = ? AND f.seq > ? AND f.seq <= ? ORDER BY f.seq`);
  for (const row of rows.iterate(log, seq, end)) {
    const one = read(stored.sound(row));
    if (one === undefined) continue;
    said.push(one);
    size += one.text.length;
    if (size >= textAtOnce) return { said, upTo: one.place.seq };
  }
  return { said, upTo: Math.max(seq, end) };
};

// Of a value only the version in force says what is so now.
const shown = `${from} AND f.log = ? AND f.seq = ? AND f.session IS NOT NULL AND (chat = 1 OR EXISTS
  (SELECT 1 FROM d_in_force AS v WHERE v.key = f.key AND v.log = f.log AND v.seq = f.seq))`;

// Whether the agent has this message from another turn by now, or not any more. The entry of the
// queue says in which it was given last.
const isGivenElsewhere = ({ sql }: LogFile, one: Entry): boolean => {
  if (!entryKinds.understands(one) || one.kind !== 'msg.user') return false;
  const row = sql(
    'SELECT log, seq, text FROM d_in_force JOIN entries USING (log, seq) WHERE key = ?',
  ).get(itemKey(one));
  const last = row && stored.sound(row);
  if (last === undefined || !entryKinds.understands(last) || last.kind !== 'queue') return false;
  return last.body.status !== 'given' || last.body.turn !== one.body.turn;
};

export const sayings = (
  file: LogFile,
  last: (log: string) => number,
  run: Steps['run'],
): Sayings => {
  const one = (text: string, { log, seq }: Place): Entry | undefined => {
    const row = file.sql(text).get(log, seq);
    return row && stored.sound(row);
  };
  return {
    saidAfter: (log, seq) => run(() => saidAfter(file, last(log), log, seq)),
    saidAt: (place) => run(() => read(one(`${from} AND f.log = ? AND f.seq = ?`, place))),
    messageAt: (session, place) => run(() => messageAt(file, session, place)),
    shownAt: (place) =>
      run(() => {
        const entry = one(shown, place);
        return entry && isGivenElsewhere(file, entry) ? undefined : read(entry);
      }),
  };
};
