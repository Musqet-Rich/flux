import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { freeRoom } from '../test/free-room.ts';
import { type BoxWorries, boxWorries, type BoxWorriesOptions } from './box-worries.ts';
import type { Draft } from './log/log-store.ts';

const gigabyte = 1024 ** 3;
const minute = 60_000;
const day = 24 * 60 * minute;
const start = 10 * day;

beforeEach(() => {
  vi.useFakeTimers({ now: start });
});
afterEach(() => {
  vi.useRealTimers();
});

interface World {
  readonly disk: { left: number };
  readonly changed: ReturnType<typeof vi.fn<() => void>>;
  readonly said: string[];
  readonly begin: (last?: BoxWorriesOptions['last']) => BoxWorries;
}

const world = (): World => {
  const disk = { left: 5 * gigabyte };
  freeRoom(() => disk.left);
  const changed = vi.fn<() => void>();
  const said: string[] = [];
  return {
    disk,
    changed,
    said,
    begin: (last) => {
      const worries = boxWorries({
        folder: '/data',
        last,
        now: () => vi.getMockedSystemTime()?.getTime() ?? 0,
        changed,
        isUnwritten: () => false,
        warn: (sentence) => {
          said.push(sentence);
        },
      });
      onTestFinished(worries.close);
      worries.look();
      return worries;
    },
  };
};

const result = (code: string | null): Draft => ({
  kind: 'command.result',
  body: { id: 'x', state: code === null ? 'done' : 'refused', code },
});

test('little room is said once from less than 1 GB on, and is over at 2 GB', () => {
  const { disk, changed, said, begin } = world();
  const { now } = begin();
  const pass = (left: number): object => {
    disk.left = left;
    vi.advanceTimersByTime(minute);
    return now();
  };
  expect(pass(gigabyte)).toEqual({});
  expect(pass(gigabyte - 4096)).toEqual({ diskLow: start + 2 * minute });
  expect(said).toEqual([expect.stringMatching(/^the disk with \/data has less than 1 GB left/u)]);
  // Around the line it stays the same one.
  expect(pass(gigabyte + 4096)).toEqual({ diskLow: start + 2 * minute });
  expect(pass(0)).toEqual({ diskLow: start + 2 * minute });
  expect(changed).toHaveBeenCalledTimes(1);
  expect(pass(2 * gigabyte)).toEqual({});
  expect(changed).toHaveBeenCalledTimes(2);
  expect(pass(0)).toEqual({ diskLow: start + 6 * minute });
  expect(said).toHaveLength(2);
});

test('it goes on over a restart as the same one, and each start says it at the terminal', () => {
  const { disk, changed, said, begin } = world();
  disk.left = gigabyte / 2;
  expect(begin({ diskLow: 5 }).now()).toEqual({ diskLow: 5 });
  expect(begin({ diskLow: 5 }).now()).toEqual({ diskLow: 5 });
  expect(changed).not.toHaveBeenCalled();
  expect(said).toHaveLength(2);
});

test('a disk that does not say what is left changes nothing', () => {
  const { begin, said } = world();
  freeRoom(() => {
    throw new TypeError('no answer');
  });
  expect(begin().now()).toEqual({});
  expect(said).toEqual([]);
  expect(begin({ diskLow: 5 }).now()).toEqual({ diskLow: 5 });
});

test('a session that was refused another one is told of once, however often it asks', () => {
  const { changed, begin } = world();
  const { now, saw } = begin();
  saw([result(null), result('team_full')]);
  expect(now()).toEqual({});
  saw([result(null), result('opened_enough')]);
  vi.advanceTimersByTime(day - minute);
  saw([result('opened_enough')]);
  expect(now()).toEqual({ opensRefused: start });
  expect(changed).toHaveBeenCalledTimes(1);
  // If it goes on, it is told of again a day later.
  vi.advanceTimersByTime(minute);
  expect(now()).toEqual({});
  saw([result('opened_enough')]);
  expect(now()).toEqual({ opensRefused: start + day });
});

test('a refusal of a time yet to come is over, so that the next one is told of', () => {
  const { begin } = world();
  const { now, saw } = begin({ opensRefused: start + 365 * day });
  expect(now()).toEqual({});
  saw([result('opened_enough')]);
  expect(now()).toEqual({ opensRefused: start });
});

test('one that is closed looks no more', () => {
  const { disk, begin } = world();
  const { now, close } = begin();
  close();
  disk.left = 0;
  vi.advanceTimersByTime(5 * minute);
  expect(now()).toEqual({});
});
