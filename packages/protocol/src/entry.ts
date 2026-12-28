import { guards } from './guards.ts';
import { ids } from './ids.ts';
import { limits } from './limits.ts';
import type { Reading } from './read-json.ts';
import { readJson } from './read-json.ts';

// One place in a log (1-log, 2.2 and 2.4). Whoever holds it keeps `text` and passes that on,
// character for character, so an older box can hand on what it does not understand. An entry
// travels as this text inside a frame, never as an object that is written again.
//
// A refused entry stops every other box at that number of the log for good, as they take only the
// next one. So whoever writes an entry reads its text back with `entry.read` before it stores it.

export interface Entry {
  type: 'entry';
  text: string;
  log: string;
  seq: number;
  stamp: number;
  time: number;
  // `body` is checked by kind, elsewhere. An unknown kind or a senseless body is kept all the same.
  kind: string;
  body: unknown;
  session?: string | undefined;
  term?: number | undefined;
}

// An entry that is gone on purpose. It may stand for any entry, and counts as held.
export interface Hole {
  type: 'hole';
  text: string;
  log: string;
  seq: number;
}

type Fields = Omit<Entry, 'type' | 'text'>;

const { isWhole, isOptional, isText, isShape } = guards;

const isPlace = isShape<Pick<Entry, 'log' | 'seq'>>({ log: ids.isLog, seq: isWhole(1) });

const isEntry = isShape<Fields>({
  log: ids.isLog,
  seq: isWhole(1),
  stamp: isWhole(0),
  // The last moment a `Date` can hold.
  time: isWhole(0, 8.64e15),
  kind: isText(64),
  body: (value): value is unknown => value !== undefined,
  session: isOptional(ids.isSession),
  term: isOptional(isWhole(1)),
});

const read = (input: unknown): Reading<Entry | Hole> => {
  const json = readJson(input, limits.entry);
  if (!json.ok) return json;
  const { text, data } = json.value;
  if (guards.isRecord(data) && data['gone'] === true && isPlace(data)) {
    return { ok: true, value: { type: 'hole', text, log: data.log, seq: data.seq } };
  }
  if (!isEntry(data)) return { ok: false, refusal: 'bad_shape' };
  const { log, seq, stamp, time, kind, body, session, term } = data;
  return {
    ok: true,
    value: { type: 'entry', text, log, seq, stamp, time, kind, body, session, term },
  };
};

const writeHole = (log: string, seq: number): string => JSON.stringify({ log, seq, gone: true });

export const entry: { read: typeof read; writeHole: typeof writeHole } = { read, writeHole };
