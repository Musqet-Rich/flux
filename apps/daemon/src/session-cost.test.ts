import type { EventPayloads } from '@flux/protocol';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import type { EventInput } from './create-event-log.ts';
import { createEventLog } from './create-event-log.ts';
import { openDatabase } from './open-database.ts';
import { sessionCost } from './session-cost.ts';

const turn = (payload: EventPayloads['turn.ended']): EventInput => ({
  type: 'turn.ended',
  payload,
});
const cleared: EventInput = { type: 'session.cleared', payload: {} };

// The `total_cost_usd` of each `result` in a captured fixture: what a daemon before
// `totalCostUsd` logged as each turn's `costUsd`.
const totals = (name: string): number[] =>
  readFileSync(new URL(`../test/fixtures/claude/${name}.jsonl`, import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.includes('"type":"result"'))
    .map((l) => (JSON.parse(l) as { total_cost_usd: number }).total_cost_usd);

const old = (name: string): EventInput[] => totals(name).map((costUsd) => turn({ costUsd }));

const fold = (harness: 'claude' | 'pi' | 'opencode', rows: EventInput[]) => {
  const log = createEventLog({ db: openDatabase(':memory:') });
  for (const row of rows) log.append('s', row);
  log.append('s', { type: 'msg.user', payload: { text: 'not a turn' } });
  log.append('other', { type: 'turn.ended', payload: { costUsd: 9 } });
  return sessionCost(log, { session: 's', harness });
};

const close = (n: number): unknown => expect.closeTo(n, 9);

test("an old log's running totals cost the last, not their sum", () => {
  expect(fold('claude', old('session-two-turns'))).toMatchObject({
    costUsd: close(0.396245),
    turns: 2,
  });
});

test('slash commands restating the total in an old log add nothing', () => {
  expect(fold('claude', old('effort-set')).costUsd).toBeCloseTo(0.5642425, 9);
});

test('a total that falls in an old log is a new process, counted whole', () => {
  const rows = [...old('session-two-turns'), ...old('effort-set')];
  expect(fold('claude', rows).costUsd).toBeCloseTo(0.396245 + 0.5642425, 9);
});

test('a clear starts a new total even where it is higher than the last', () => {
  const rows = [turn({ costUsd: 0.2 }), cleared, turn({ costUsd: 0.3 })];
  expect(fold('claude', rows).costUsd).toBeCloseTo(0.5, 9);
});

test('a Claude session costs its last total where the total rides with each turn', () => {
  const rows = [
    turn({ costUsd: 0.0098346, totalCostUsd: 0.0098346 }),
    turn({ costUsd: 0.0056252, totalCostUsd: 0.0154598 }),
  ];
  expect(fold('claude', rows).costUsd).toBeCloseTo(0.0154598, 9);
});

test("the total is followed where a turn's own cost was lost or never known", () => {
  // A process killed mid-turn takes that turn's own figure with it, while the resumed total keeps
  // the spend; a daemon restarted under a resumed agent logs the total alone.
  const rows = [
    turn({ costUsd: 0.1, totalCostUsd: 0.1 }),
    turn({ costUsd: 0.05, totalCostUsd: 0.3 }),
    turn({ totalCostUsd: 0.4 }),
  ];
  expect(fold('claude', rows).costUsd).toBeCloseTo(0.4, 9);
});

test('old rows, a clear, then rows with the total: each total counted from its start', () => {
  const rows = [
    ...old('session-two-turns'),
    cleared,
    turn({ costUsd: 0.5, totalCostUsd: 0.5 }),
    turn({ costUsd: 0.1, totalCostUsd: 0.6 }),
  ];
  expect(fold('claude', rows).costUsd).toBeCloseTo(0.396245 + 0.6, 9);
});

test('an old log carried on by a daemon that logs the total adds only the new turns', () => {
  const rows = [
    ...old('session-two-turns'),
    turn({ costUsd: 0.01, totalCostUsd: 0.406245 }),
    turn({ costUsd: 0, totalCostUsd: 0.406245 }),
  ];
  expect(fold('claude', rows).costUsd).toBeCloseTo(0.406245, 9);
});

test.each(['pi', 'opencode'] as const)('%s turns are summed as they are', (harness) => {
  const rows = [turn({ costUsd: 0.1 }), turn({ costUsd: 0.2 })];
  expect(fold(harness, rows).costUsd).toBeCloseTo(0.3, 9);
});

test('usage is summed and a turn with no cost still counts', () => {
  const usage = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };
  const rows = [turn({ usage }), turn({ costUsd: 0.25, usage })];
  expect(fold('claude', rows)).toEqual({
    costUsd: 0.25,
    usage: { input: 2, output: 4, cacheRead: 6, cacheWrite: 8 },
    turns: 2,
  });
});
