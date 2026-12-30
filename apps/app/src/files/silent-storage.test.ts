import { folderFiles } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { bytesOfLength, HandBoxFile } from '../../test/hand-box-file.ts';
import { HandKeep } from '../../test/hand-keep.ts';
import type { Step } from '../../test/hand-storage.ts';
import { HandStorage } from '../../test/hand-storage.ts';
import type { Download } from './downloads.ts';
import { Downloads } from './downloads.ts';
import { holdFile } from './hold-file.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const { part } = folderFiles.limits;
const large = 251 * 1_048_576;
const first = { box: 'box-1', path: 'first', name: 'first' };
const second = { box: 'box-1', path: 'second', name: 'second' };
const opening: Step[] = ['room', 'lock', 'folder', 'file', 'writer'];
const later: Step[] = ['write', 'close'];
const pass = (time: number): Promise<unknown> => vi.advanceTimersByTimeAsync(time);

const start = (silent: Step) => {
  const storage = new HandStorage();
  storage.quota = large * 2;
  storage.silent = silent;
  storage.put();
  const file = new HandBoxFile(bytesOfLength(part * 2 + 3));
  const device = new HandKeep();
  const downloads = new Downloads({ read: () => file.read, hold: holdFile, keep: device.keep });
  const now = (of: typeof first): Download | undefined => downloads.now().get(Downloads.keyOf(of));
  const names = (): string[] => device.saved.map(({ name }) => name);
  const contents = (): Promise<Uint8Array[]> =>
    Promise.all(device.saved.map(async ({ blob }) => new Uint8Array(await blob.arrayBuffer())));
  // What is on the disk, and the locks for it.
  const left = (): number[] => [storage.files.size, storage.locked.length];
  return { storage, file, downloads, now, names, contents, left };
};

test.each(opening)('%s: without an answer the file is held in memory', async (step) => {
  const { storage, file, downloads, now, names, contents } = start(step);
  downloads.start(first);
  downloads.start(second);
  await pass(4900);
  expect([now(first)?.state, now(second)?.state]).toEqual(['going', 'queued']);
  await pass(2000);
  expect(now(first)?.state).toBe('done');
  await pass(6000);
  expect(names()).toEqual(['first', 'second']);
  expect(await contents()).toEqual([file.content, file.content]);
  expect(storage.writes).toBe(0);
});

test.each(opening)('%s: an answer that comes too late leaves nothing', async (step) => {
  const { storage, downloads, names, left } = start(step);
  downloads.start(first);
  await pass(7000);
  expect(names()).toEqual(['first']);
  storage.answer();
  await pass(10);
  expect(left()).toEqual([0, 0]);
  expect([names(), storage.writes]).toEqual([['first'], 0]);
});

test.each(opening)('%s: an answer in time is still taken, and the disk used', async (step) => {
  const { storage, downloads, names, left } = start(step);
  downloads.start(first);
  await pass(4500);
  storage.answer();
  await pass(1000);
  expect([names(), storage.writes, left()]).toEqual([['first'], 3, [1, 1]]);
});

test('one too large for the memory has no place then', async () => {
  const { storage, left } = start('writer');
  const held = holdFile(large);
  await pass(5000);
  await expect(held).resolves.toBeUndefined();
  storage.answer();
  await pass(10);
  expect(left()).toEqual([0, 0]);
});

test.each([...opening, ...later])('%s: Cancel lets the next one begin at once', async (step) => {
  const { storage, file, downloads, now, names, contents, left } = start(step);
  downloads.start(first);
  downloads.start(second);
  await pass(1000);
  expect([now(first)?.state, now(second)?.state]).toEqual(['going', 'queued']);
  downloads.stop(first);
  await pass(0);
  expect([now(first), now(second)?.state]).toEqual([undefined, 'going']);
  storage.answer();
  await pass(1000);
  downloads.start(first);
  await pass(1000);
  expect(names()).toEqual(['second', 'first']);
  expect(await contents()).toEqual([file.content, file.content]);
  await pass(120_000);
  expect(left()).toEqual([0, 0]);
});

test.each(opening)('%s: a canceled one can be pressed again at once', async (step) => {
  const { storage, downloads, now, names, left } = start(step);
  downloads.start(first);
  await pass(1000);
  downloads.stop(first);
  downloads.start(first);
  await pass(4900);
  expect(now(first)).toMatchObject({ state: 'going', has: 0 });
  await pass(2000);
  expect([now(first)?.state, names()]).toEqual(['done', ['first']]);
  storage.answer();
  await pass(10);
  expect(left()).toEqual([0, 0]);
});

test.each(later)(
  '%s: what the canceled one still does is not taken for the new one',
  async (step) => {
    const { storage, file, downloads, now, names, left } = start(step);
    downloads.start(first);
    await pass(1000);
    downloads.stop(first);
    file.delay = 2000;
    downloads.start(first);
    storage.answer();
    await pass(1000);
    expect(now(first)).toMatchObject({ state: 'going', has: 0 });
    expect(left()).toEqual([0, 0]);
    await pass(10_000);
    expect(names()).toEqual(['first']);
  },
);

test.each(later)('%s: without Cancel it stands still, and the next one waits', async (step) => {
  const { downloads, now, names } = start(step);
  downloads.start(first);
  downloads.start(second);
  await pass(60_000);
  expect([now(first)?.state, now(second)?.state, names()]).toEqual(['going', 'queued', []]);
});
