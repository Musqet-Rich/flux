import { folderFiles } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { bytesOfLength, HandBoxFile } from '../../test/hand-box-file.ts';
import { PartsAhead } from './parts-ahead.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const { part } = folderFiles.limits;

// So many parts from here on, put together.
const taken = async (ahead: PartsAhead, count: number): Promise<number[]> => {
  if (count === 0) return [];
  const { bytes } = await ahead.next();
  return [...bytes, ...(await taken(ahead, count - 1))];
};
const passed = async <T>(work: Promise<T>): Promise<T> => {
  await vi.advanceTimersByTimeAsync(200_000);
  return work;
};

test('a quick line has four parts on their way, and they come in their order', async () => {
  const file = new HandBoxFile(bytesOfLength(part * 9 + 7));
  const all = await passed(taken(new PartsAhead(file.read, 0), 10));
  expect(Uint8Array.from(all)).toEqual(file.content);
  expect(file.asked).toEqual(Array.from({ length: 10 }, (_, at) => at * part));
  expect(file.most).toBe(4);
});

test('a slow line has one', async () => {
  const file = new HandBoxFile(bytesOfLength(part * 5));
  file.delay = 6000;
  await passed(taken(new PartsAhead(file.read, 0), 5));
  expect(file.most).toBe(1);
});

test('a box that sends less at a time, or more, is asked for what comes after that', async () => {
  const file = new HandBoxFile(bytesOfLength(part * 2));
  file.part = 50_000;
  const all = await passed(taken(new PartsAhead(file.read, 0), 8));
  expect(Uint8Array.from(all)).toEqual(file.content);
  expect(file.asked).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((at) => at * 50_000));
  expect(file.most).toBe(4);
  file.part = part + 9;
  const more = await passed(taken(new PartsAhead(file.read, 0), 2));
  expect(Uint8Array.from(more)).toEqual(file.content);
});
