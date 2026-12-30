import { expect, test, vi } from 'vitest';

import type { ModelUsage } from '../agent/agent.ts';
import { UsageLeft } from './usage-left.ts';

const large = (output: number): ModelUsage => ({ model: 'large', output });

const saying = (...usage: ModelUsage[]): { takeUsage: () => Promise<ModelUsage[]> } => ({
  takeUsage: () => Promise.resolve(usage),
});

test('what one account paid for waits for a turn of that one', async () => {
  const left = new UsageLeft();
  left.startedFor('one');
  await left.keep(saying(large(1)));
  left.startedFor('two');
  await left.keep(saying(large(2)));
  await left.keep(saying(large(3)));
  expect(left.take('two')).toEqual([large(2), large(3)]);
  expect(left.take('two')).toEqual([]);
  expect(left.take(null)).toEqual([]);
  expect(left.take('one')).toEqual([large(1)]);
});

test('a turn whose agent did not say what it used does not pass for one that is counted', async () => {
  const left = new UsageLeft();
  left.startedFor('one');
  await left.keep(saying(large(1)));
  expect(left.takeCut('one')).toBeUndefined();
  await left.readFrom({ takeUsage: () => Promise.reject(new Error('it is gone')) });
  expect(left.takeCut('one')).toBeUndefined();
  await left.readFrom(saying(large(2)));
  expect(left.takeCut('one')).toEqual([large(1), large(2)]);
  // Of the one before, and not of the one that runs now.
  left.startedFor('one');
  expect(left.takeCut('one')).toBeUndefined();
});

test('an agent that does not answer is waited for only a while', async () => {
  vi.useFakeTimers();
  const left = new UsageLeft();
  const reading = left.readFrom({ takeUsage: () => new Promise(() => {}) });
  await vi.advanceTimersByTimeAsync(2000);
  await reading;
  expect(left.takeCut('one')).toBeUndefined();
});
