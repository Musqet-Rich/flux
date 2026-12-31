import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { type Waiting, waitForTurns } from './wait-for-turns.ts';

const minute = 60_000;
const none = new Set<string>();
const change = {
  sessions: none,
  kinds: none,
  logs: none,
  commands: none,
  settings: none,
  mended: [],
  isUnclear: false,
};

let runs: string[];
let isOver: boolean;
let told: [readonly string[], number][];
let watching: Set<Parameters<Waiting['store']['watch']>[0]>;
let isDone: boolean;

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  [runs, isOver, told, watching, isDone] = [['a'], false, [], new Set(), false];
});
afterEach(() => {
  vi.useRealTimers();
});

const wait = async (more: Partial<Waiting> = {}): Promise<void> => {
  await waitForTurns({
    runs: () => runs,
    store: {
      watch: (seen) => {
        watching.add(seen);
        return () => {
          watching.delete(seen);
        };
      },
    },
    now: () => vi.getMockedSystemTime()?.getTime() ?? 0,
    isOver: () => isOver,
    tell: (...what) => {
      told.push(what);
    },
    ...more,
  });
  isDone = true;
};
const written = async (): Promise<void> => {
  for (const seen of watching) seen(change);
  await vi.advanceTimersByTimeAsync(0);
};
const left = (): unknown[] => [isDone, watching.size, vi.getTimerCount()];
const over = [true, 0, 0];

test('nothing runs: it does not wait, and says nothing', async () => {
  runs = [];
  await wait();
  expect(told).toEqual([]);
  expect(left()).toEqual(over);
});

test('it is over with the write that ends the last one', async () => {
  void wait();
  await written();
  expect(isDone).toBe(false);
  runs = [];
  await written();
  expect(left()).toEqual(over);
});

test('it says for whom it waits only when that is another', async () => {
  void wait();
  await written();
  runs = ['a', 'b'];
  await written();
  await written();
  expect(told).toEqual([
    [['a'], 10 * minute],
    [['a', 'b'], 10 * minute],
  ]);
});

test('one that never ends is waited for ten minutes', async () => {
  void wait();
  await vi.advanceTimersByTimeAsync(10 * minute - 1000);
  expect(isDone).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(left()).toEqual(over);
});

test('a computer that slept meanwhile does not wait anew', async () => {
  void wait();
  vi.setSystemTime(8 * 60 * minute);
  await vi.advanceTimersByTimeAsync(1000);
  expect(left()).toEqual(over);
});

test('it ends within a second if it is told not to wait, or if nothing is written at the end', async () => {
  void wait();
  isOver = true;
  await vi.advanceTimersByTimeAsync(1000);
  expect(left()).toEqual(over);
});

test('what goes wrong meanwhile ends it', async () => {
  const tell = vi.fn<Waiting['tell']>().mockImplementationOnce(() => {});
  const waiting = wait({ tell }).catch((error: unknown) => error);
  tell.mockImplementation(() => {
    throw new Error('no');
  });
  runs = ['a', 'b'];
  await written();
  expect(await waiting).toMatchObject({ message: 'no' });
  expect(left()).toEqual([false, 0, 0]);
});
