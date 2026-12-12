import { expect, test } from 'vitest';

import type { Provenance } from './turn-provenance.ts';
import { turnProvenance } from './turn-provenance.ts';

// Turn provenance's rules (ADR 0042 § 4) on their own, for what the supervisor table
// (create-session-supervisor-provenance-turns.test.ts) cannot pin down: which writes each turn
// consumes, and which wait.

const { edge, ended, hasUnconsumed, interrupted, opened, wrote } = turnProvenance;

interface State {
  provenance: Provenance;
}

const at = (folds = true): State => ({ provenance: turnProvenance.fresh(folds) });

// A turn the operator's write started, its edge crossed, now running.
const runningTurn = (folds = true): State => {
  const s = at(folds);
  wrote(s, ['operator'], true);
  edge(s);
  return s;
};

const m1 = { manager: 'm1' };

test('each sender is named as its source; anything else is the daemon itself', () => {
  expect(turnProvenance.sourceOf('operator')).toBe('operator');
  expect(turnProvenance.sourceOf(m1)).toBe('manager:m1');
  expect(turnProvenance.sourceOf('wake')).toBe('wake');
  expect(turnProvenance.sourceOf('other')).toBe('self');
});

test('on a folding harness a write mid-turn joins the turn, consumed at its end', () => {
  const s = runningTurn();
  wrote(s, [m1], false);
  expect(turnProvenance.current(s)).toEqual(['manager:m1', 'operator']);
  expect(hasUnconsumed(s)).toBe(true);
  ended(s, false);
  expect(turnProvenance.current(s)).toEqual([]);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a write the end of the turn overtook waits, and the next turn to open takes it', () => {
  const s = runningTurn();
  // Sent after the agent's `result` but before the supervisor read it: the binder still has it.
  wrote(s, [m1], false);
  ended(s, true);
  expect(hasUnconsumed(s)).toBe(true);
  expect(opened(s, false, false)).toBeNull();
  expect(turnProvenance.current(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
});

test("a wake and the operator's write both left pending at a turn's end make the next turn the operator's", () => {
  // Claude ran both as one later turn, its prompt the wake's entries with the operator's words
  // after them: that turn is the operator's, so the report gate exempts it (ADR 0042 § 19).
  const s = runningTurn();
  wrote(s, ['wake'], false);
  wrote(s, ['operator'], false);
  ended(s, true);
  expect(opened(s, false, false)).toBeNull();
  expect(turnProvenance.current(s)).toEqual(['operator', 'wake']);
});

test('a turn the agent paused to compact stays paused until it ends, an auto-compaction or all', () => {
  const s = runningTurn();
  turnProvenance.pausing(s);
  wrote(s, ['other'], false, true);
  // Claude compacts by itself later in the same turn: the agent's own pause still stands.
  expect(opened(s, true, true)).toBeNull();
  expect(turnProvenance.paused(s)).toBe(true);
  ended(s, false);
  expect(turnProvenance.paused(s)).toBe(false);
});

test('a pause ends with its turn: a write starting the next, or the process gone', () => {
  const s = runningTurn();
  turnProvenance.pausing(s);
  wrote(s, ['wake'], true);
  const gone = runningTurn();
  turnProvenance.pausing(gone);
  turnProvenance.discard(gone);
  expect([turnProvenance.paused(s), turnProvenance.paused(gone)]).toEqual([false, false]);
});

test("the binder's settle window forgets every write no turn took, a /compact included", () => {
  const s = runningTurn();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  ended(s, true);
  turnProvenance.settled(s);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a write that starts a turn drops what the binder forgot, keeping a /compact', () => {
  const s = runningTurn();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  ended(s, true);
  // A nudge step, sent as a turn of its own: the binder no longer has the manager's write.
  wrote(s, ['other'], true);
  expect(edge(s)).toEqual(['self']);
  expect(hasUnconsumed(s)).toBe(true);
  // The /compact's lines in that turn log no second row.
  expect(opened(s, true, false)).toBeNull();
  expect(hasUnconsumed(s)).toBe(false);
});

test('on a harness that runs a mid-turn write as its own turn (opencode), it waits for that turn', () => {
  const s = runningTurn(false);
  wrote(s, [m1], false);
  expect(turnProvenance.current(s)).toEqual(['operator']);
  ended(s, true);
  opened(s, false, false);
  expect(edge(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('on opencode a turn names only the writes it takes, not the others waiting', () => {
  const s = at(false);
  wrote(s, [m1], false, false, [4]);
  wrote(s, ['operator'], false, false, [5]);
  expect(edge(s)).toEqual(['manager:m1']);
  expect(turnProvenance.own(s)).toEqual([4]);
  ended(s, false);
  expect(edge(s)).toEqual(['operator']);
  expect(turnProvenance.own(s)).toEqual([5]);
});

test("the oldest write waiting is the turn's own; the others add their sources and stay", () => {
  const s = at();
  wrote(s, [m1], false);
  wrote(s, ['operator'], false);
  expect(edge(s)).toEqual(['manager:m1', 'operator']);
  expect(hasUnconsumed(s)).toBe(true);
  ended(s, true);
  opened(s, false, false);
  expect(edge(s)).toEqual(['operator']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a turn the agent starts by itself carries nothing', () => {
  expect(edge(at())).toEqual([]);
});

test('a write crossing an edge behind the /compact: the compaction logs self, the write waits', () => {
  const s = at();
  wrote(s, ['other'], false, true);
  wrote(s, ['operator'], false);
  expect(edge(s)).toBeNull();
  expect(opened(s, true, false)).toEqual(['self']);
  ended(s, true);
  expect(hasUnconsumed(s)).toBe(true);
  expect(edge(s)).toEqual(['operator']);
  expect(hasUnconsumed(s)).toBe(false);
});

test("a write sent while the compaction's own turn runs waits for the next turn, not joining it", () => {
  const s = runningTurn();
  // The agent's own flux_compact, then its turn ends; the compaction opens as the box's own.
  wrote(s, ['other'], false, true);
  ended(s, false);
  expect(opened(s, true, false)).toEqual(['self']);
  expect(turnProvenance.inCompaction(s)).toBe(true);
  // A manager writes while it compacts: the compaction stays the box's own.
  wrote(s, [m1], false);
  expect(turnProvenance.current(s)).toEqual(['self']);
  ended(s, true);
  expect(turnProvenance.inCompaction(s)).toBe(false);
  // The next turn's first line takes it, and its edge logs it as the manager's.
  expect(opened(s, false, false)).toBeNull();
  expect(edge(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a /compact first in line that opens with no compaction lines did nothing: it takes nothing else', () => {
  const s = runningTurn();
  wrote(s, ['other'], false, true);
  wrote(s, [m1], false);
  ended(s, true);
  expect(opened(s, false, false)).toEqual([]);
  expect(edge(s)).toBeNull();
  expect(hasUnconsumed(s)).toBe(true);
  ended(s, true);
  expect(opened(s, false, false)).toBeNull();
  expect(turnProvenance.current(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
});

test("with the session running, a turn with no compaction lines and a write ahead of the /compact is the write's", () => {
  // Its edge came (the write's own), so it is no /compact turn.
  const s = at();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  expect(opened(s, false, true)).toBeNull();
  expect(turnProvenance.current(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(true);
});

test('with no edge, a turn with no compaction lines while a /compact waits behind a write is that /compact', () => {
  // A /compact turn shows no `requesting`: one that did nothing logs [] and the write waits.
  const s = runningTurn();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  ended(s, true);
  expect(opened(s, false, false)).toEqual([]);
  expect(hasUnconsumed(s)).toBe(true);
  ended(s, true);
  expect(opened(s, false, false)).toBeNull();
  expect(edge(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('the compaction opens as self even behind a folded write re-marked to wait', () => {
  // The /compact and a write W both sent during the turn; it ends with W pending in the binder.
  const s = runningTurn();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  ended(s, true);
  expect(opened(s, true, false)).toEqual(['self']);
  // W still waits, for its own turn or the settle window.
  ended(s, true);
  expect(opened(s, false, false)).toBeNull();
  expect(turnProvenance.current(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a stray edge with a write ahead of the /compact: the compaction logs self, the write waits', () => {
  const s = runningTurn();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  ended(s, true);
  expect(edge(s)).toBeNull();
  expect(opened(s, true, false)).toEqual(['self']);
  expect(hasUnconsumed(s)).toBe(true);
});

test('a stray edge with a write ahead of the /compact and no compaction lines is the write', () => {
  const s = at();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  expect(edge(s)).toBeNull();
  expect(opened(s, false, true)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(true);
});

test("an interrupt makes the running turn the operator's and discards what was sent", () => {
  const s = runningTurn();
  wrote(s, ['other'], false, true);
  interrupted(s);
  expect(turnProvenance.current(s)).toEqual(['operator']);
  expect(hasUnconsumed(s)).toBe(false);
  turnProvenance.discard(s);
  expect(turnProvenance.current(s)).toEqual([]);
});

// ADR 0049: an interrupted turn's end is no reply to the operator, until the next turn.
test('an interrupt marks the running turn stopped until it ends', () => {
  const s = runningTurn();
  expect(turnProvenance.stopped(s)).toBe(false);
  interrupted(s);
  expect(turnProvenance.stopped(s)).toBe(true);
  ended(s, false);
  expect(turnProvenance.stopped(s)).toBe(false);
});

test('an interrupt with no turn running leaves no provenance behind', () => {
  const s = at(false);
  interrupted(s);
  expect(turnProvenance.current(s)).toEqual([]);
});

// What a manager's read names (ADR 0046): the writes the turn is on and those queued behind it.
test("a read sees the turn's own write, a write folded into it, and one waiting for its own turn", () => {
  const folding = at();
  wrote(folding, ['operator'], true, false, [3]);
  edge(folding);
  wrote(folding, [m1], false, false, [4]);
  expect(turnProvenance.inFlight(folding)).toEqual({
    turn: [
      { seq: 3, source: 'operator' },
      { seq: 4, source: 'manager:m1' },
    ],
    queued: [],
  });
  // The turn ends with the binder still holding a write: the folded one waits for a turn now.
  ended(folding, true);
  expect(turnProvenance.inFlight(folding)).toEqual({
    turn: [],
    queued: [{ seq: 4, source: 'manager:m1' }],
  });
  const queuing = at(false);
  wrote(queuing, ['operator'], true, false, [3]);
  edge(queuing);
  wrote(queuing, [m1], false, false, [4]);
  expect(turnProvenance.inFlight(queuing)).toEqual({
    turn: [{ seq: 3, source: 'operator' }],
    queued: [{ seq: 4, source: 'manager:m1' }],
  });
});

test('a held batch pairs each row with its sender; a wake riding along has no row of its own', () => {
  const batch = at();
  wrote(batch, [m1, 'operator'], true, false, [7, 8]);
  edge(batch);
  expect(turnProvenance.inFlight(batch).turn).toEqual([
    { seq: 7, source: 'manager:m1' },
    { seq: 8, source: 'operator' },
  ]);
  expect(turnProvenance.own(batch)).toEqual([7, 8]);
  const rider = at();
  wrote(rider, ['wake', 'operator'], true, false, [9]);
  edge(rider);
  expect(turnProvenance.inFlight(rider).turn).toEqual([{ seq: 9, source: 'operator' }]);
});

test('a write whose echo the turn read is consumed at its end, even with another still pending', () => {
  const s = runningTurn();
  wrote(s, [m1], false, false, [5], 1);
  wrote(s, ['wake'], false, false, [6], 2);
  turnProvenance.echoed(s, 1);
  // B's echo never came, so the binder still has it pending: it waits; A does not.
  ended(s, true);
  expect(turnProvenance.inFlight(s).queued).toEqual([{ seq: 6, source: 'wake' }]);
});

test("an echo marks only the write with the binder's id, never another, and none once it is gone", () => {
  const s = runningTurn();
  wrote(s, [m1], false, false, [5], 1);
  wrote(s, ['wake'], false, false, [6], 2);
  // The binder matched write 3, which this never had (taken or discarded): nothing is marked.
  turnProvenance.echoed(s, 3);
  turnProvenance.echoed(s, 2);
  ended(s, true);
  expect(turnProvenance.inFlight(s).queued).toEqual([{ seq: 5, source: 'manager:m1' }]);
});
