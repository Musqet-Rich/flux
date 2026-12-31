import type { KnownEntry } from '@flux/protocol';

import type { Tried } from './trial-ways.ts';

const hour = 3_600_000;

// So many turns in a row that finished or failed on a "carry on" are enough, however far apart.
const most = 3;

interface Row {
  readonly mine: Set<string>;
  // What the operator or a manager wrote.
  readonly written: Set<string>;
  // The same but for what is only to be known.
  readonly words: Set<string>;
  // What the operator or a manager wrote and its agent does not have yet.
  readonly waiting: Set<string>;
  // Of the turns that it opened by itself, the one that runs.
  own: string | undefined;
  // Somebody wrote to it in that one.
  isAsked: boolean;
  // When the last turn that it was given ended, if that read a "carry on" and had what it needs to answer.
  read: number | undefined;
  // The turns that finished or failed on one, since anybody had a word with it.
  inRow: number;
  // It crashed in a turn of its own just now, and these stood then. `read`: nothing if somebody had written.
  crash: Pick<Row, 'read' | 'inRow'> | undefined;
}

const newRow = (): Row => ({
  mine: new Set(),
  written: new Set(),
  words: new Set(),
  waiting: new Set(),
  own: undefined,
  isAsked: false,
  read: undefined,
  inRow: 0,
  crash: undefined,
});

const atEnd = (row: Row, one: Extract<KnownEntry, { kind: 'turn.ended' }>): void => {
  const { turn, how, read } = one.body;
  const isOwn = row.own === turn;
  const isWithout = !row.isAsked && row.waiting.size === 0;
  const last = isWithout ? row.read : undefined;
  row.crash = isOwn && how === 'cut' ? { read: last, inRow: row.inRow } : undefined;
  if (how === 'finished' && read.length === 0) return;
  const isOfMine = read.some((id) => row.mine.has(id));
  const hasWord = read.some((id) => row.words.has(id));
  row.read = isOfMine && !hasWord && how !== 'out' ? one.time : undefined;
  // A turn that read what somebody wrote is none of them, whatever else it read.
  if (read.some((id) => row.written.has(id))) row.inRow = 0;
  else if (isOfMine && (how === 'finished' || how === 'failed')) row.inRow += 1;
  else if (how === 'finished') row.inRow = 0;
};

const wrote = (row: Row, one: Extract<KnownEntry, { kind: 'queue' }>): void => {
  const { id, status, onlyToKnow } = one.body;
  row.written.add(id);
  if (status === 'given') row.inRow = 0;
  if (onlyToKnow === true) return;
  row.words.add(id);
  // The count begins anew with the word, and not once more for as long as that waits.
  if (status === 'waiting' && !row.waiting.has(id)) row.inRow = 0;
  if (status === 'waiting') row.waiting.add(id);
  else row.waiting.delete(id);
  if (status === 'given') row.isAsked = true;
};

// An agent that crashes in the turns that it opens by itself is told to carry on, but not without end: not
// within an hour of a turn on another "carry on", nor after three of them in a row (4-session-life, 3.2).
export const trialOwnCrash = ({ entries }: Pick<Tried, 'entries'>): string[] => {
  const rows = new Map<string, Row>();
  return entries.flatMap((one) => {
    const session = (one.kind === 'command' ? one.body.to : one.session) ?? '';
    const row = rows.get(session) ?? newRow();
    rows.set(session, row);
    // The "carry on" after that is the operator's wish.
    if (one.kind === 'command' && one.body.name === 'session.continue') {
      row.inRow = 0;
      row.crash = undefined;
    }
    if (one.kind === 'session.state' && one.body.doing === 'turn' && one.body.turn) {
      const { id, openedBy } = one.body.turn;
      const own = openedBy === 'agent' ? id : undefined;
      if (own !== row.own) row.isAsked = false;
      row.own = own;
    }
    if (one.kind === 'turn.ended') atEnd(row, one);
    if (one.kind !== 'queue') return [];
    if (one.body.from !== 'flux') wrote(row, one);
    const { id, what, status } = one.body;
    if (what !== 'carry_on' || row.mine.has(id)) return [];
    row.mine.add(id);
    const { crash } = row;
    row.crash = undefined;
    // One that is held waits until the operator says so.
    if (crash === undefined || status === 'held') return [];
    const isSoon = crash.read !== undefined && one.time - crash.read < hour;
    return isSoon || crash.inRow >= most
      ? [`${session} crashes in its own turns again and again, and is told to carry on (${id})`]
      : [];
  });
};
