import type { FluxEvent } from '@flux/protocol';

import type { WakeTurn } from '../store/wake-turns.ts';
import type { TimelineEntry } from './fold-tool-runs.ts';
import { foldToolRuns } from './fold-tool-runs.ts';

// The timeline's rows with each wake turn's (store/wake-turns.ts) behind one "Woke for N" row
// (ADR 0042 § 7, Rendering), so a manager's wakes don't crowd the operator's chat with it.
// Folded after foldToolRuns, so a tool run inside the turn stays a fold inside this one; a run
// never straddles a span's edge, since every row that opens or closes one is not a tool call.
// The turn's `notify`, `report`, `choices`, `push`, `ask`, answer, offered-file and `open` rows
// stay outside it, after its row, and so does every reply it wrote: the agent logs each text
// block as its own `msg.assistant` row, so a reply split by tool calls is several rows, and every
// one is the manager talking to the operator. A turn with no notify or report (a Director's, or
// one whose report lands in a later turn) still keeps them all: text is never folded; tool calls
// and the turn's other bookkeeping rows (its wake text, state changes) are.
// Open, the row shows every row of the turn in log order. A message the turn did not take as its
// own is the operator's: it is never folded, and the span ends at it, whatever the store said.
// `keepFrom` is the caller's hold, as foldToolRuns': a span with a row from that seq on stays
// flat, so rows on screen (a wake's first rows, drawn before its turn started) never collapse
// under an operator scrolled up into them. A turn whose rows all stay outside has no row, and
// one the window's top edge cuts keeps what is left.

export type { WakeTurn } from '../store/wake-turns.ts';

export interface WakeFold {
  kind: 'wake';
  // The turn's `turn.started` seq, which no row has, so an open fold stays open as rows land.
  seq: number;
  // Every row of the turn in the window, in log order; `kept` those shown while it is closed.
  entries: TimelineEntry[];
  kept: TimelineEntry[];
  text: string;
}

const outside = new Set([
  'msg.assistant',
  'notify',
  'ask',
  'ask.answered',
  'manager.answered',
  'file.offered',
  'open',
  'report',
  'choices',
  'push',
]);

const firstSeq = (entry: TimelineEntry): number =>
  entry.kind === 'fold' ? (entry.rows[0]?.seq ?? entry.seq) : entry.seq;

const inside = (turn: WakeTurn, seq: number): boolean =>
  seq >= turn.from && (turn.until === null || seq < turn.until);

const rowOf = (entry: TimelineEntry, type: string): boolean =>
  entry.kind === 'row' && entry.row.type === type;

const foreign = (turn: WakeTurn, entry: TimelineEntry): boolean =>
  rowOf(entry, 'msg.user') && !turn.writes.includes(entry.seq);

const wokeText = (entries: number | null): string =>
  entries === null ? 'Woke' : `Woke for ${entries} report${entries === 1 ? '' : 's'}`;

const group = (
  turn: WakeTurn,
  run: TimelineEntry[],
  keepFrom: number | null,
): (TimelineEntry | WakeFold)[] => {
  if (keepFrom !== null && (run.at(-1)?.seq ?? 0) >= keepFrom) return run;
  const kept = run.filter((entry) => entry.kind === 'row' && outside.has(entry.row.type));
  if (kept.length === run.length) return run;
  return [{ kind: 'wake', seq: turn.seq, entries: run, kept, text: wokeText(turn.entries) }];
};

// The first turn whose span ends after `seq`: `turns` are in seq order, as the log lists them.
const firstAfter = (turns: readonly WakeTurn[], seq: number): number => {
  let low = 0;
  let high = turns.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if ((turns[mid]?.until ?? Infinity) <= seq) low = mid + 1;
    else high = mid;
  }
  return low;
};

export const foldWakeTurns = (
  rows: readonly FluxEvent[],
  turns: readonly WakeTurn[],
  keepFrom: number | null = null,
): (TimelineEntry | WakeFold)[] => {
  const out: (TimelineEntry | WakeFold)[] = [];
  let run: TimelineEntry[] = [];
  let current: WakeTurn | null = null;
  let next = firstAfter(turns, rows[0]?.seq ?? 0);
  const flush = (): void => {
    if (current !== null) out.push(...group(current, run, keepFrom));
    run = [];
    current = null;
  };
  // Turns an operator's message ended here: the rest of their rows lie flat.
  const ended = new Set<number>();
  for (const entry of foldToolRuns(rows, keepFrom)) {
    const seq = firstSeq(entry);
    while (next < turns.length && (turns[next]?.until ?? Infinity) <= seq) next += 1;
    const turn = turns[next];
    const live = turn !== undefined && inside(turn, seq) && !ended.has(turn.seq);
    const within = live && !foreign(turn, entry) ? turn : null;
    if (live && within === null) ended.add(turn.seq);
    if (within !== current) flush();
    if (within === null) out.push(entry);
    else {
      current = within;
      run.push(entry);
    }
  }
  flush();
  return out;
};
