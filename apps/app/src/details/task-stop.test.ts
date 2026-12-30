import { expect, test } from 'vitest';

import type { ListedCommand } from '../connection/commander.ts';
import { taskStop } from './task-stop.ts';

const minute = 60_000;
const stop = (state: ListedCommand['state']): ListedCommand => ({
  id: 'stop',
  name: 'task.stop',
  to: 'one',
  args: { task: 'b1' },
  made: 0,
  ends: 10 * minute,
  state,
});
const read = (state: ListedCommand['state'], isAwake: boolean, now: number): string | undefined =>
  taskStop([stop(state)], { session: 'one', task: 'b1' }, { isUp: true, isAwake, now }).text;

test('a stop is promised to a box that sleeps only for as long as it waits', () => {
  expect(read({ state: 'accepted' }, false, 0)).toBe(
    'It is stopped if its box wakes within 10 minutes.',
  );
  expect(read({ state: 'accepted' }, false, 9.5 * minute)).toBe(
    'It is stopped if its box wakes within 1 minute.',
  );
});

test('without an answer nobody knows whether it was stopped', () => {
  const words =
    'What runs in the background was not stopped, as far as is known: no answer in time.';
  expect(read({ state: 'no_answer' }, true, 11 * minute)).toBe(words);
  expect(read({ state: 'started' }, true, 11 * minute)).toBe(words);
});
