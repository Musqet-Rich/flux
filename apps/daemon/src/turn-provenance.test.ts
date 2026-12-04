import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { Provenance } from './turn-provenance.ts';
import { turnProvenance } from './turn-provenance.ts';

// Turn provenance's rules (ADR 0042 § 4) on their own; create-session-supervisor-provenance.test.ts
// has them through the real supervisor and the fake agent.

const { edge, ended, hasUnconsumed, interrupted, opened, wrote } = turnProvenance;

interface State {
  state: SessionState;
  provenance: Provenance;
}

const at = (state: SessionState): State => ({ state, provenance: turnProvenance.fresh() });

test('each sender is named as its source; anything else is the daemon itself', () => {
  expect(turnProvenance.sourceOf('operator')).toBe('operator');
  expect(turnProvenance.sourceOf({ manager: 'm1' })).toBe('manager:m1');
  expect(turnProvenance.sourceOf('wake')).toBe('wake');
  expect(turnProvenance.sourceOf('other')).toBe('self');
});

test('a write that starts a turn is its provenance, carried and consumed at the edge', () => {
  const s = at('idle');
  wrote(s, 'operator', true);
  expect(hasUnconsumed(s)).toBe(true);
  expect(edge(s)).toEqual(['operator']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a write during a running turn joins it and is consumed when the turn ends', () => {
  const s = at('idle');
  wrote(s, 'operator', true);
  edge(s);
  s.state = 'running';
  wrote(s, { manager: 'm1' }, false);
  expect(turnProvenance.current(s)).toEqual(['manager:m1', 'operator']);
  expect(hasUnconsumed(s)).toBe(true);
  ended(s);
  expect(turnProvenance.current(s)).toEqual([]);
  expect(hasUnconsumed(s)).toBe(false);
});

test('an answered ask keeps the turn, so a write while waiting on it joins the turn', () => {
  const s = at('waiting_user');
  wrote(s, 'wake', false);
  expect(turnProvenance.current(s)).toEqual(['wake']);
});

test('writes sent between turns are all taken by the next edge', () => {
  const s = at('idle');
  wrote(s, { manager: 'm2' }, false);
  wrote(s, 'operator', false);
  expect(turnProvenance.current(s)).toEqual([]);
  expect(edge(s)).toEqual(['manager:m2', 'operator']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a turn the agent starts by itself carries nothing', () => {
  expect(edge(at('idle'))).toEqual([]);
});

test("the agent's own /compact joins no running turn and outlives its end, for its own turn", () => {
  const s = at('idle');
  wrote(s, 'operator', true);
  edge(s);
  s.state = 'running';
  wrote(s, 'other', false, true);
  expect(turnProvenance.current(s)).toEqual(['operator']);
  ended(s);
  expect(hasUnconsumed(s)).toBe(true);
  opened(s, true);
  expect(turnProvenance.current(s)).toEqual(['self']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a /compact next in line starts the turn at the edge as self; a write behind it waits', () => {
  const s = at('idle');
  wrote(s, 'other', false, true);
  wrote(s, 'operator', false);
  expect(edge(s)).toEqual(['self']);
  expect(hasUnconsumed(s)).toBe(true);
  ended(s);
  expect(hasUnconsumed(s)).toBe(true);
  expect(edge(s)).toEqual(['operator']);
  expect(hasUnconsumed(s)).toBe(false);
});

test('a /compact sent while idle with nothing pending starts its own self turn', () => {
  const s = at('idle');
  wrote(s, 'other', true, true);
  expect(edge(s)).toEqual(['self']);
});

test('a turn that opens without the compaction lines takes the /compact but is not self', () => {
  const s = at('idle');
  wrote(s, 'other', false, true);
  opened(s, false);
  expect(hasUnconsumed(s)).toBe(false);
  expect(turnProvenance.current(s)).toEqual([]);
});

test('a turn that opens with nothing waiting changes nothing', () => {
  const s = at('idle');
  wrote(s, 'operator', true);
  opened(s, true);
  expect(turnProvenance.current(s)).toEqual(['operator']);
});

test("an interrupt makes the turn the operator's and discards what was sent", () => {
  const s = at('idle');
  wrote(s, { manager: 'm1' }, true);
  edge(s);
  s.state = 'running';
  wrote(s, 'other', false, true);
  interrupted(s);
  expect(turnProvenance.current(s)).toEqual(['manager:m1', 'operator']);
  expect(hasUnconsumed(s)).toBe(false);
  turnProvenance.discard(s);
  expect(turnProvenance.current(s)).toEqual([]);
});
