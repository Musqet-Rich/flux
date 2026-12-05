import type { KnownEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { openTasks } from './open-tasks.ts';

// § 4's open background tasks (ADR 0042): the current process's, for at most 30 minutes idle.

const minute = 60_000;

const event = (type: string, payload: object): KnownEvent =>
  ({ session: 'c', seq: 1, at: '', type, payload }) as unknown as KnownEvent;

const started = (taskId: string) =>
  event('task.started', { taskId, toolUseId: 'u', description: 'd', background: true });
const ended = (taskId: string) => event('task.ended', { taskId, status: 'completed', summary: '' });
const state = (s: string) => event('session.state', { state: s });

const feed = (events: KnownEvent[], now = 0) => {
  const tasks = openTasks();
  for (const e of events) tasks.observe(e, now);
  return tasks;
};

test('a task counts from its start to its end', () => {
  expect(feed([state('running'), started('t1')]).counts('c', 0)).toBe(true);
  expect(feed([state('running'), started('t1'), ended('t1')]).counts('c', 0)).toBe(false);
  expect(feed([state('running'), started('t1')]).counts('other', 0)).toBe(false);
  const foreground = event('task.started', {
    taskId: 't2',
    toolUseId: 'u',
    description: 'd',
    background: false,
  });
  expect(feed([state('running'), foreground]).counts('c', 0)).toBe(false);
});

test('a task the process left open stops counting when the process ends', () => {
  const tasks = feed([state('running'), started('t1'), state('ended'), state('running')]);
  expect(tasks.counts('c', 0)).toBe(false);
});

test('a task stops counting once the session has been idle 30 minutes', () => {
  const tasks = feed([state('running'), started('t1'), state('idle')], 5 * minute);
  expect(tasks.lapsesAt('c')).toBe(35 * minute);
  expect(tasks.counts('c', 35 * minute - 1)).toBe(true);
  expect(tasks.counts('c', 35 * minute)).toBe(false);
  // Running again restarts the clock.
  tasks.observe(state('running'), 40 * minute);
  expect(tasks.counts('c', 40 * minute)).toBe(true);
  expect(tasks.lapsesAt('c')).toBeNull();
});
