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

// ADR 0063 § 6.2: the compaction warning folded into a turn with no sender (a background task's)
// leaves it with none, so the report gate still asks it to report; run as its own turn, it is
// the daemon's.
test("the daemon's own write joins no running turn, and its own turn is `{self}`", () => {
  const s = at();
  edge(s);
  wrote(s, ['other'], false);
  expect(turnProvenance.current(s)).toEqual([]);
  expect(turnProvenance.selfOnly(s)).toBe(false);
  ended(s, true);
  expect(edge(s)).toEqual(['self']);
});

test('a write the end of the turn overtook waits, and the next turn to open takes it', () => {
  const s = runningTurn();
  // Sent after the agent's `result` but before the supervisor read it: the binder still has it.
  wrote(s, [m1], false);
  ended(s, true);
  expect(hasUnconsumed(s)).toBe(true);
  opened(s);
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
  opened(s);
  expect(turnProvenance.current(s)).toEqual(['operator', 'wake']);
});

test('on a harness that runs a mid-turn write as its own turn (opencode), it waits for that turn', () => {
  const s = runningTurn(false);
  wrote(s, [m1], false);
  expect(turnProvenance.current(s)).toEqual(['operator']);
  ended(s, true);
  opened(s);
  expect(edge(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('on opencode a turn names only the writes it takes, not the others waiting', () => {
  const s = at(false);
  wrote(s, [m1], false, [4]);
  wrote(s, ['operator'], false, [5]);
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
  opened(s);
  expect(edge(s)).toEqual(['operator']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a turn the agent starts by itself carries nothing', () => {
  expect(edge(at())).toEqual([]);
});

test("an interrupt makes the running turn the operator's and discards what was sent", () => {
  const s = runningTurn(false);
  wrote(s, [m1], false);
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
  wrote(folding, ['operator'], true, [3]);
  edge(folding);
  wrote(folding, [m1], false, [4]);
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
  wrote(queuing, ['operator'], true, [3]);
  edge(queuing);
  wrote(queuing, [m1], false, [4]);
  expect(turnProvenance.inFlight(queuing)).toEqual({
    turn: [{ seq: 3, source: 'operator' }],
    queued: [{ seq: 4, source: 'manager:m1' }],
  });
});

test('a held batch pairs each row with its sender; a wake riding along has no row of its own', () => {
  const batch = at();
  wrote(batch, [m1, 'operator'], true, [7, 8]);
  edge(batch);
  expect(turnProvenance.inFlight(batch).turn).toEqual([
    { seq: 7, source: 'manager:m1' },
    { seq: 8, source: 'operator' },
  ]);
  expect(turnProvenance.own(batch)).toEqual([7, 8]);
  const rider = at();
  wrote(rider, ['wake', 'operator'], true, [9]);
  edge(rider);
  expect(turnProvenance.inFlight(rider).turn).toEqual([{ seq: 9, source: 'operator' }]);
});

test('a write whose echo the turn read is consumed at its end, even with another still pending', () => {
  const s = runningTurn();
  wrote(s, [m1], false, [5], 1);
  wrote(s, ['wake'], false, [6], 2);
  turnProvenance.echoed(s, 1);
  // B's echo never came, so the binder still has it pending: it waits; A does not.
  ended(s, true);
  expect(turnProvenance.inFlight(s).queued).toEqual([{ seq: 6, source: 'wake' }]);
});

test("an echo marks only the write with the binder's id, never another, and none once it is gone", () => {
  const s = runningTurn();
  wrote(s, [m1], false, [5], 1);
  wrote(s, ['wake'], false, [6], 2);
  // The binder matched write 3, which this never had (taken or discarded): nothing is marked.
  turnProvenance.echoed(s, 3);
  turnProvenance.echoed(s, 2);
  ended(s, true);
  expect(turnProvenance.inFlight(s).queued).toEqual([{ seq: 5, source: 'manager:m1' }]);
});
