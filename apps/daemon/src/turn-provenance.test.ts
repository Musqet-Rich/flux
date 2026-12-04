import { expect, test } from 'vitest';

import type { Provenance } from './turn-provenance.ts';
import { turnProvenance } from './turn-provenance.ts';

// Turn provenance's rules (ADR 0042 § 4) on their own; create-session-supervisor-provenance.test.ts
// has them through the real supervisor and the fake agents.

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

test('a write that starts a turn is its provenance, carried and consumed at the edge', () => {
  const s = at();
  wrote(s, ['operator'], true);
  expect(hasUnconsumed(s)).toBe(true);
  expect(edge(s)).toEqual(['operator']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a write carrying several senders gives the turn every one', () => {
  const s = at();
  wrote(s, [m1, 'operator'], true);
  expect(edge(s)).toEqual(['manager:m1', 'operator']);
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
  expect(opened(s, false)).toBeNull();
  expect(turnProvenance.current(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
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
  expect(opened(s, true)).toBeNull();
  expect(hasUnconsumed(s)).toBe(false);
});

test('on a harness that runs a mid-turn write as its own turn (opencode), it waits for that turn', () => {
  const s = runningTurn(false);
  wrote(s, [m1], false);
  expect(turnProvenance.current(s)).toEqual(['operator']);
  ended(s, true);
  opened(s, false);
  expect(edge(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a write between turns, before the next is taken, waits for it', () => {
  const s = runningTurn();
  ended(s, false);
  wrote(s, ['wake'], false);
  expect(turnProvenance.current(s)).toEqual([]);
  expect(edge(s)).toEqual(['wake']);
});

test("the oldest write waiting is the turn's own; the others add their sources and stay", () => {
  const s = at();
  wrote(s, [m1], false);
  wrote(s, ['operator'], false);
  expect(edge(s)).toEqual(['manager:m1', 'operator']);
  expect(hasUnconsumed(s)).toBe(true);
  ended(s, true);
  opened(s, false);
  expect(edge(s)).toEqual(['operator']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a turn the agent starts by itself carries nothing', () => {
  expect(edge(at())).toEqual([]);
});

test("the agent's own /compact joins no running turn and opens its own as self", () => {
  const s = runningTurn();
  wrote(s, ['other'], false, true);
  expect(turnProvenance.current(s)).toEqual(['operator']);
  ended(s, true);
  expect(hasUnconsumed(s)).toBe(true);
  expect(opened(s, true)).toEqual(['self']);
  expect(turnProvenance.current(s)).toEqual(['self']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a write crossing an edge behind the /compact: the compaction logs self, the write waits', () => {
  const s = at();
  wrote(s, ['other'], false, true);
  wrote(s, ['operator'], false);
  expect(edge(s)).toBeNull();
  expect(opened(s, true)).toEqual(['self']);
  ended(s, true);
  expect(hasUnconsumed(s)).toBe(true);
  expect(edge(s)).toEqual(['operator']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a /compact first in line that opens with no compaction lines did nothing: it takes nothing else', () => {
  const s = runningTurn();
  wrote(s, ['other'], false, true);
  wrote(s, [m1], false);
  ended(s, true);
  expect(opened(s, false)).toEqual([]);
  expect(edge(s)).toBeNull();
  expect(hasUnconsumed(s)).toBe(true);
  ended(s, true);
  expect(opened(s, false)).toBeNull();
  expect(turnProvenance.current(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
});

test("a turn that opens with no compaction lines and a write ahead of the /compact is the write's", () => {
  const s = at();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  expect(opened(s, false)).toBeNull();
  expect(turnProvenance.current(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(true);
});

test('the compaction opens as self even behind a folded write re-marked to wait', () => {
  // The /compact and a write W both sent during the turn; it ends with W pending in the binder.
  const s = runningTurn();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  ended(s, true);
  expect(opened(s, true)).toEqual(['self']);
  // W still waits, for its own turn or the settle window.
  ended(s, true);
  expect(opened(s, false)).toBeNull();
  expect(turnProvenance.current(s)).toEqual(['manager:m1']);
  expect(hasUnconsumed(s)).toBe(false);
});

// A stray edge (a late answer on an idle session) while a /compact waits: the turn's first line
// logs its one row, whoever's it is.
test('a stray edge with a /compact waiting defers to the compaction, which logs self', () => {
  const s = at();
  wrote(s, ['other'], false, true);
  expect(edge(s)).toBeNull();
  expect(hasUnconsumed(s)).toBe(true);
  expect(opened(s, true)).toEqual(['self']);
  expect(edge(s)).toBeNull();
});

test('a stray edge with a write ahead of the /compact: the compaction logs self, the write waits', () => {
  const s = runningTurn();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  ended(s, true);
  expect(edge(s)).toBeNull();
  expect(opened(s, true)).toEqual(['self']);
  expect(hasUnconsumed(s)).toBe(true);
});

test('a stray edge before a /compact that did nothing: its first line logs what it took', () => {
  const s = at();
  wrote(s, ['other'], false, true);
  expect(edge(s)).toBeNull();
  expect(opened(s, false)).toEqual([]);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a stray edge with a write ahead of the /compact and no compaction lines is the write', () => {
  const s = at();
  wrote(s, [m1], false);
  wrote(s, ['other'], false, true);
  expect(edge(s)).toBeNull();
  expect(opened(s, false)).toEqual(['manager:m1']);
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

test('an interrupt with no turn running leaves no provenance behind', () => {
  const s = at(false);
  interrupted(s);
  expect(turnProvenance.current(s)).toEqual([]);
});
