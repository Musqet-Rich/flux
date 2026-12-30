import { expect, test, vi } from 'vitest';

import type { ModelUsage } from '../agent/agent.ts';
import { UsageLeft } from './usage-left.ts';

const large = (output: number): ModelUsage => ({ model: 'large', output });

const saying = (...usage: ModelUsage[]): { takeUsage: () => Promise<ModelUsage[]> } => ({
  takeUsage: () => Promise.resolve(usage),
});

const taken = (left: UsageLeft, account: string | null): readonly ModelUsage[] => {
  let all: readonly ModelUsage[] = [];
  left.take(account, (usage) => {
    all = usage;
  });
  return all;
};
const cut = (left: UsageLeft): readonly ModelUsage[] | undefined => {
  let all: readonly ModelUsage[] | undefined;
  left.takeCut('one', (usage) => {
    all = usage;
  });
  return all;
};

test('what one account paid for waits for a turn of that one', async () => {
  const left = new UsageLeft();
  left.startedFor('one');
  await left.keep(saying(large(1)));
  left.startedFor('two');
  await left.keep(saying(large(2)));
  await left.keep(saying(large(3)));
  expect(taken(left, 'two')).toEqual([large(2), large(3)]);
  expect(taken(left, 'two')).toEqual([]);
  expect(taken(left, null)).toEqual([]);
  expect(taken(left, 'one')).toEqual([large(1)]);
});

test('a turn whose agent did not say what it used does not pass for one that is counted', async () => {
  const left = new UsageLeft();
  left.startedFor('one');
  await left.keep(saying(large(1)));
  expect(cut(left)).toBeUndefined();
  await left.readFrom({ takeUsage: () => Promise.reject(new Error('it is gone')) });
  expect(cut(left)).toBeUndefined();
  await left.readFrom(saying(large(2)));
  expect(cut(left)).toEqual([large(1), large(2)]);
  // Of the one before, and not of the one that runs now.
  left.startedFor('one');
  expect(cut(left)).toBeUndefined();
});

test('an agent that does not answer is waited for only a while', async () => {
  vi.useFakeTimers();
  const left = new UsageLeft();
  const reading = left.readFrom({ takeUsage: () => new Promise(() => {}) });
  await vi.advanceTimersByTimeAsync(2000);
  await reading;
  expect(cut(left)).toBeUndefined();
});

test('an answer that comes late counts for the next turn, as the agent does not say it twice', async () => {
  vi.useFakeTimers();
  const left = new UsageLeft();
  left.startedFor('one');
  const answer = Promise.withResolvers<ModelUsage[]>();
  const reading = left.keep({ takeUsage: () => answer.promise });
  await vi.advanceTimersByTimeAsync(2000);
  expect(await reading).toBe(false);
  expect(taken(left, 'one')).toEqual([]);
  answer.resolve([large(7)]);
  await vi.advanceTimersByTimeAsync(0);
  expect(taken(left, 'one')).toEqual([large(7)]);
});

test('what could not be written is there for the next try', async () => {
  const left = new UsageLeft();
  left.startedFor('one');
  await left.readFrom(saying(large(1)));
  expect(() => {
    left.takeCut('one', () => {
      throw new Error('the disk is full');
    });
  }).toThrow('full');
  expect(cut(left)).toEqual([large(1)]);
});
