import type { KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { Place } from './about.ts';
import type { LogFile } from './log-file.ts';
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
  // Nothing also for what a limited member had no business to write.
  shownAt: (place: Place) => Said | undefined;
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

const read = (row: Record<string, unknown>): Said | undefined => {
  const one = stored.sound(row);
  if (!entryKinds.understands(one) || one.session === undefined) return undefined;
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
    const one = read(row);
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

export const sayings = (
  file: LogFile,
  last: (log: string) => number,
  run: Steps['run'],
): Sayings => {
  const one = (text: string, { log, seq }: Place): Said | undefined => {
    const row = file.sql(text).get(log, seq);
    return row && read(row);
  };
  return {
    saidAfter: (log, seq) => run(() => saidAfter(file, last(log), log, seq)),
    saidAt: (place) => run(() => one(`${from} AND f.log = ? AND f.seq = ?`, place)),
    shownAt: (place) => run(() => one(shown, place)),
  };
};
