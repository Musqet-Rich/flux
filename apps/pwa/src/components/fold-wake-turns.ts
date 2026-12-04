import type { FluxEvent } from '@flux/protocol';

import type { WakeTurn } from '../store/wake-turns.ts';
import type { TimelineEntry } from './fold-tool-runs.ts';
import { foldToolRuns } from './fold-tool-runs.ts';

// The timeline's rows with each wake turn's (store/wake-turns.ts) behind one "Woke for N" row
// (ADR 0042 § 7, Rendering), so a manager's wakes don't crowd the operator's chat with it.
// Folded after foldToolRuns (`keepFrom` is its hold), so a tool run inside the turn stays a fold
// inside this one; a run never straddles a span's edge, since every row that opens or closes one
// is not a tool call. The turn's `notify` and `ask` rows stay outside it, after its row, and so
// does its last reply when it has a notify: what the manager says to the operator is never
// hidden. The span stops at the operator's first message, so from there on the turn lies flat.
// A turn whose rows all stay outside has no row, and one the window's top edge cuts keeps what
// is left. A wake turn is never flat before it folds, so this needs no hold of its own.

// For the timeline's prop, so the screen need not reach into the store for it.
export type { WakeTurn } from '../store/wake-turns.ts';

export interface WakeFold {
  kind: 'wake';
  // The turn's `turn.started` seq, which no row has, so an open fold stays open as rows land.
  seq: number;
  entries: TimelineEntry[];
  text: string;
}

const firstSeq = (entry: TimelineEntry): number =>
  entry.kind === 'fold' ? (entry.rows[0]?.seq ?? entry.seq) : entry.seq;

const inside = (turn: WakeTurn, seq: number): boolean =>
  seq >= turn.from && (turn.until === null || seq < turn.until);

const rowOf = (entry: TimelineEntry, type: string): boolean =>
  entry.kind === 'row' && entry.row.type === type;

const wokeText = (entries: number | null): string =>
  entries === null ? 'Woke' : `Woke for ${entries} report${entries === 1 ? '' : 's'}`;

const group = (turn: WakeTurn, run: TimelineEntry[]): (TimelineEntry | WakeFold)[] => {
  const notified = run.some((entry) => rowOf(entry, 'notify'));
  const reply = notified ? run.findLast((entry) => rowOf(entry, 'msg.assistant')) : undefined;
  const shown = (entry: TimelineEntry): boolean =>
    entry === reply || rowOf(entry, 'notify') || rowOf(entry, 'ask');
  const folded = run.filter((entry) => !shown(entry));
  const kept = run.filter((entry) => shown(entry));
  if (folded.length === 0) return kept;
  return [{ kind: 'wake', seq: turn.seq, entries: folded, text: wokeText(turn.entries) }, ...kept];
};

// `turns` in seq order, as the log lists them; rows too.
export const foldWakeTurns = (
  rows: readonly FluxEvent[],
  turns: readonly WakeTurn[],
  keepFrom: number | null = null,
): (TimelineEntry | WakeFold)[] => {
  const out: (TimelineEntry | WakeFold)[] = [];
  let run: TimelineEntry[] = [];
  let current: WakeTurn | null = null;
  let next = 0;
  const flush = (): void => {
    if (current !== null) out.push(...group(current, run));
    run = [];
    current = null;
  };
  for (const entry of foldToolRuns(rows, keepFrom)) {
    const seq = firstSeq(entry);
    while (next < turns.length && (turns[next]?.until ?? Infinity) <= seq) next += 1;
    const turn = turns[next];
    const within = turn !== undefined && inside(turn, seq) ? turn : null;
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
