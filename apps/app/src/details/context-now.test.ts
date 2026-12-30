import { expect, test } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import type { ListedCommand } from '../connection/commander.ts';
import { contextNow } from './context-now.ts';

const rowOf = (more: Parameters<typeof madeState>[0]) => madeRow('one', { state: madeState(more) });
const lines = (more: Parameters<typeof madeState>[0], setting = 300_000): string[] =>
  contextNow.facts(rowOf(more), setting).map(({ name, value }) => `${name}: ${String(value)}`);

test('the size, what it was after the last time, and where it compacts next', () => {
  const compactAt = { setting: 300_000, at: 300_000, why: 'setting' } as const;
  expect(lines({ context: 84_000, contextCompacted: 9000, compactAt })).toEqual([
    'Size: 84,000 tokens. It was 9,000 tokens after it was last compacted.',
    'Compacts at: 300,000 tokens',
  ]);
  expect(lines({ context: 84_000 })[0]).toBe('Size: 84,000 tokens');
  expect(lines({ context: 9000, contextCompacted: 9000 })[0]).toBe('Size: 9,000 tokens');
});

test('before its first turn is over only the setting is known', () => {
  expect(lines({})).toEqual([
    'Size: Not known until its next turn is over',
    'Compacts at: 300,000 tokens, as in the settings.',
  ]);
  expect(contextNow.about(rowOf({}), 300_000)).toBe('Up to 300,000 tokens');
});

test.each([
  ['window', 167_000, '167,000 tokens. Its model has no room for more.'],
  ['room', 90_000, '90,000 tokens: the setting is too low for this session.'],
] as const)('another point than the setting says why: %s', (why, at, text) => {
  const compactAt = { setting: 300_000, at, why };
  expect(lines({ context: 50_000, compactAt })[1]).toBe(`Compacts at: ${text}`);
});

test('what its box said of an earlier setting is not shown as the point in force', () => {
  const compactAt = { setting: 300_000, at: 167_000, why: 'window' } as const;
  const row = rowOf({ context: 50_000, compactAt });
  expect(contextNow.about(row, 300_000)).toBe('50,000 of 167,000 tokens');
  expect(contextNow.about(row, 100_000)).toBe('50,000 of 100,000 tokens');
});

test('it is empty before the first turn, and after a clear until the next one', () => {
  const turn = { id: 't2', openedBy: 'message' } as const;
  expect(contextNow.isEmpty(rowOf({ turn: null }))).toBe(true);
  expect(contextNow.isEmpty(rowOf({ turn }))).toBe(false);
  expect(contextNow.isEmpty(rowOf({ turn, history: { id: 'h1', after: 't2' } }))).toBe(true);
  expect(contextNow.isEmpty(rowOf({ turn, history: { id: 'h1', after: 't1' } }))).toBe(false);
});

test('a turn, compacting and what was left running all count as work', () => {
  const task = { id: 'b1', title: 'pnpm dev', sort: 'command' } as const;
  expect(contextNow.isAtWork(rowOf({}))).toBe(false);
  expect(contextNow.isAtWork(rowOf({ doing: 'turn' }))).toBe(true);
  expect(contextNow.isAtWork(rowOf({ doing: 'compact' }))).toBe(true);
  expect(contextNow.isAtWork(rowOf({ background: [task] }))).toBe(true);
});

const command = (
  state: ListedCommand['state'],
  more: Partial<ListedCommand> = {},
): ListedCommand => ({
  id: 'c1',
  name: 'session.clear',
  to: idOf('one'),
  args: {},
  made: noon,
  ends: noon + 600_000,
  state,
  ...more,
});
const here = { isUp: true, isAwake: true, now: noon };
const asked = (all: ListedCommand[], where = here) =>
  contextNow.asked(all, rowOf({}), 'session.clear', where);

test('how the last press stands: on its way, for a box asleep, without a line, and refused', () => {
  const sending = command({ state: 'sending' });
  expect(asked([sending])).toEqual({ text: 'Being sent.', isBad: false, isAsked: true });
  expect(asked([sending], { ...here, isAwake: false }).text).toContain('when its box wakes');
  expect(asked([sending], { ...here, isUp: false }).text).toContain('no connection');
  expect(asked([command({ state: 'accepted' })]).text).toBe('Waits for its box.');
  expect(asked([command({ state: 'started' })]).text).toBe('Its box is at it.');
  const refused = asked([command({ state: 'refused', code: 'not_possible' })]);
  expect(refused).toMatchObject({ isBad: true, isAsked: false });
  expect(refused.text).toContain('The context was not cleared: something');
});

test('one that is done, of another session or for something else says nothing', () => {
  const nothing = { text: undefined, isBad: false, isAsked: false };
  expect(asked([])).toEqual(nothing);
  expect(asked([command({ state: 'sending' }, { to: idOf('two') })])).toEqual(nothing);
  expect(asked([command({ state: 'sending' }, { name: 'session.compact' })])).toEqual(nothing);
});
