import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import { claudeCost } from './claude-cost.ts';
import type { Pending } from './map-claude-line.ts';
import { mapClaudeLine } from './map-claude-line.ts';
import { parseStreamLine } from './parse-stream-line.ts';

// Each fixture's lines in turn through one mapper state, as one session's adapter sees processes
// one after another; the cost fields of every `turn.ended`.
const turnCosts = (...names: string[]) => {
  const pending: Pending = { tools: new Map(), thinking: null, agents: new Map() };
  return names.flatMap((name) =>
    readFileSync(new URL(`../../test/fixtures/claude/${name}.jsonl`, import.meta.url), 'utf8')
      .split('\n')
      .flatMap((l) => {
        const line = parseStreamLine(l);
        return line === null ? [] : mapClaudeLine(line, pending, '/w').events;
      })
      .flatMap((e) => (e.type === 'turn.ended' ? [e.payload] : []))
      .map(({ costUsd, totalCostUsd }) => ({ costUsd, totalCostUsd })),
  );
};

const close = (n: number): unknown => expect.closeTo(n, 9);

test('a total that grew cost the step', () => {
  expect(claudeCost.step(0.332722, 0.396245)).toBeCloseTo(0.063523, 9);
});

test('a total that stayed cost nothing', () => {
  expect(claudeCost.step(0.2332565, 0.2332565)).toBe(0);
});

test('a total that fell is a new one, all of it the turn', () => {
  expect(claudeCost.step(0.396245, 0.0098346)).toBe(0.0098346);
});

test('two turns of one process: the first names only its total, the second its step', () => {
  // With no total before it in hand (a daemon restarted under a resumed agent looks the same), a
  // result that does not say what it cost alone gives no cost.
  expect(turnCosts('session-two-turns')).toEqual([
    { costUsd: undefined, totalCostUsd: 0.33272199999999996 },
    { costUsd: close(0.063523), totalCostUsd: 0.39624499999999996 },
  ]);
});

test('slash commands that call no model cost nothing though the total is restated', () => {
  expect(turnCosts('effort-set').map((t) => t.costUsd)).toEqual([
    undefined,
    0,
    0,
    0,
    0,
    close(0.330986),
  ]);
});

test('a total that falls with a new process starts again', () => {
  const costs = turnCosts('session-two-turns', 'effort-set').map((t) => t.costUsd);
  expect(costs.slice(2, 4)).toEqual([0.2332565, 0]);
});

test("a result's own figure is the turn's cost, the step it matches", () => {
  expect(turnCosts('compact-manual')).toEqual([
    { costUsd: close(0.0098346), totalCostUsd: 0.0098346 },
    { costUsd: close(0.0056252), totalCostUsd: 0.015459800000000001 },
    { costUsd: close(0.0089763), totalCostUsd: 0.024436100000000002 },
  ]);
});

test("a result's own figure wins over the step from the total before it", () => {
  // The two-turn fixture leaves a total of 0.3962; compact-manual's first result says it cost
  // 0.0098 alone, which is taken as said rather than as a fall to a new total.
  const costs = turnCosts('session-two-turns', 'compact-manual').map((t) => t.costUsd);
  expect(costs.slice(2)).toEqual([close(0.0098346), close(0.0056252), close(0.0089763)]);
});

// One `result` line, built in the test, through the given mapper state; its `turn.ended` payload.
const resultIn = (pending: Pending) => (extra: Record<string, unknown>) => {
  const line = parseStreamLine(JSON.stringify({ type: 'result', ...extra }));
  return mapClaudeLine(line ?? { kind: 'other', data: null }, pending, '/w').events[0]?.payload;
};

test("a subagent's result names no cost and leaves the main agent's total alone", () => {
  const result = resultIn({ tools: new Map(), thinking: null, agents: new Map() });
  result({ total_cost_usd: 0.3 });
  expect(result({ total_cost_usd: 0.9, parent_tool_use_id: 'toolu_1' })).not.toHaveProperty(
    'totalCostUsd',
  );
  expect(result({ total_cost_usd: 0.4 })).toMatchObject({ costUsd: close(0.1) });
});
