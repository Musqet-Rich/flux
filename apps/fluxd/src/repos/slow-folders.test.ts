import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { SlowDisk } from '../../test/slow-disk.ts';
import { slowWorld } from '../../test/slow-world.ts';
import type { FoundRepos } from './find-repos.ts';

// A folder that gives no answer, and one on another drive in the home of a Mac. Nothing here is a real drive
// of a network, and the time is made up.

const limit = 5000;
const cutOf = async (finding: Promise<FoundRepos>): Promise<FoundRepos> => {
  await vi.advanceTimersByTimeAsync(limit);
  return finding;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const around = ['near/one', 'near/a/two', 'near/a/b/three', 'slow/four'];
const found = ['near/one', 'near/a/two', 'near/a/b/three'];

test('a folder that never answers costs none of the repos beside it', async () => {
  const { disk, at, find, named } = await slowWorld(...around);
  disk.hang(at('slow'));
  const finding = find();
  await disk.settled();
  await vi.advanceTimersByTimeAsync(limit);
  const { isCut, ...rest } = await finding;
  expect([named({ isCut, ...rest }), isCut]).toEqual([found, true]);
});

test.each([
  ['the file of a worktree', 'slow/.git'],
  ['what that file leads to', 'store/commondir'],
  ['a link', 'link'],
])('nor does %s', async (_, what) => {
  const { disk, top, at, find, named } = await slowWorld('near/a/two');
  mkdirSync(at('slow'));
  writeFileSync(at('slow/.git'), 'gitdir: ../store\n');
  symlinkSync(at('near'), at('link'));
  disk.hang(join(top, what));
  const finding = find();
  await disk.settled();
  await vi.advanceTimersByTimeAsync(limit);
  const all = await finding;
  expect(named(all)).toContain('near/a/two');
  expect(all.isCut).toBe(true);
});

test('a top that never answers ends in time as well', async () => {
  const { disk, top, find } = await slowWorld('one');
  disk.hang(top);
  const finding = find();
  await disk.settled();
  await vi.advanceTimersByTimeAsync(limit);
  expect(await finding).toEqual({ folders: [], isCut: true });
});

test('an answer that comes too late changes nothing, and the next search has it', async () => {
  const { disk, at, find, named } = await slowWorld(...around);
  disk.hang(at('slow'));
  const finding = find();
  await disk.settled();
  await vi.advanceTimersByTimeAsync(limit);
  const first = await finding;
  disk.answer();
  await disk.settled();
  expect(named(first)).toEqual(found);
  const next = await find();
  expect([named(next), next.isCut]).toEqual([
    ['near/one', 'slow/four', 'near/a/two', 'near/a/b/three'],
    false,
  ]);
});

test('a later search does not ask again while there is no answer, and does not wait for it', async () => {
  const { disk, at, find, named } = await slowWorld(...around);
  disk.hang(at('slow'));
  const finding = find();
  await disk.settled();
  await vi.advanceTimersByTimeAsync(limit);
  await finding;
  // The time stands still from here.
  const next = await find();
  expect([named(next), next.isCut]).toEqual([found, true]);
  expect(disk.asked.filter((one) => one === `readdir ${at('slow')}`)).toHaveLength(1);
});

test.each<[string, (ending: AbortController) => unknown]>([
  ['its own limit', () => vi.advanceTimersByTimeAsync(1)],
  [
    'the end of fluxd',
    (ending) => {
      ending.abort();
    },
  ],
])(
  'a search that waits for a folder gets the answer, also if %s ended another that did',
  async (_, end) => {
    const { disk, at, find, named } = await slowWorld(...around);
    disk.hang(at('slow'));
    const ending = new AbortController();
    const first = find({ signal: ending.signal });
    await disk.settled();
    await vi.advanceTimersByTimeAsync(limit - 1);
    const second = find();
    await disk.settled();
    await end(ending);
    expect((await first).isCut).toBe(true);
    disk.answer();
    const all = await second;
    expect([named(all).includes('slow/four'), all.isCut]).toEqual([true, false]);
    expect(disk.asked.filter((one) => one === `readdir ${at('slow')}`)).toHaveLength(1);
  },
);

test('one that wants all waits for the answer, and does not ask again either', async () => {
  const { disk, at, find, named } = await slowWorld(...around);
  disk.hang(at('slow'));
  const finding = find();
  await disk.settled();
  await vi.advanceTimersByTimeAsync(limit);
  await finding;
  const whole = find({ isWhole: true });
  await disk.settled();
  await vi.advanceTimersByTimeAsync(10 * limit);
  expect(disk.asked.filter((one) => one === `readdir ${at('slow')}`)).toHaveLength(1);
  disk.answer();
  const all = await whole;
  expect(named(all)).toContain('slow/four');
  expect(all.isCut).toBe(false);
});

test('one that wants all ends when fluxd does, also during a read', async () => {
  const { disk, at, find, named } = await slowWorld(...around);
  disk.hang(at('slow'));
  const ending = new AbortController();
  const whole = find({ isWhole: true, signal: ending.signal });
  await disk.settled();
  ending.abort();
  const all = await whole;
  expect([named(all), all.isCut]).toEqual([found, true]);
});

test('however many give no answer, a thread is left for the rest of fluxd', async () => {
  const names = ['a', 'b', 'c', 'd', 'e'];
  const { disk, at, find } = await slowWorld(...names);
  disk.hang(...names.map((name) => at(name)));
  const finding = find();
  await disk.settled();
  await vi.advanceTimersByTimeAsync(limit);
  await finding;
  const next = find();
  await disk.settled();
  await vi.advanceTimersByTimeAsync(limit);
  expect((await next).isCut).toBe(true);
  // The top and three of them by the first, and none by the next, which has to do without.
  expect(disk.asked.filter((one) => one.startsWith('readdir'))).toHaveLength(1 + 3);
});

test('two that give no answer in one folder leave room for the others', async () => {
  const { disk, at, find, named } = await slowWorld('slow/a', 'slow/b', 'slow/c', 'near/a/b/three');
  disk.hang(at('slow/a'), at('slow/b'), at('slow/c'));
  const finding = find();
  await disk.settled();
  await vi.advanceTimersByTimeAsync(limit);
  expect(named(await finding)).toEqual(['near/a/b/three']);
});

const many = ['code/a', 'code/b', 'code/c', 'code/d', 'code/e'];
const inCode = ({ asked }: SlowDisk): number =>
  asked.filter((one) => one.startsWith('readdir') && /code\/./u.test(one)).length;

test('a folder that is alone has three read at once', async () => {
  const { disk, at, find } = await slowWorld(...many);
  disk.hang(...many.map((name) => at(name)));
  const finding = find();
  await disk.settled();
  expect(inCode(disk)).toBe(3);
  await vi.advanceTimersByTimeAsync(limit);
  expect(await finding).toEqual({ folders: [], isCut: true });
});

test('but two while another waits, which has the next read that comes free', async () => {
  const { disk, at, find, named } = await slowWorld(...many, 'near/a/b/three');
  disk.hang(...many.map((name) => at(name)));
  const finding = find();
  await disk.settled();
  // Once there is no more to see in the other one, the third is free.
  expect(named(await cutOf(finding))).toEqual(['near/a/b/three']);
  const before = disk.asked.indexOf(`readdir ${at('near/a/b/three')}`);
  expect(inCode({ ...disk, asked: disk.asked.slice(0, before) })).toBe(2);
  expect(inCode(disk)).toBe(3);
});

test('a search that waits has the next read that comes free from another', async () => {
  const { disk, at, find } = await slowWorld(...many);
  const other = await slowWorld('one');
  disk.hang(...many.map((name) => at(name)));
  const finding = find();
  await disk.settled();
  const second = other.find({ looks: disk.looks });
  await disk.settled();
  expect(disk.asked).not.toContain(`readdir ${other.top}`);
  disk.answer(at('code/a'));
  const { folders, isCut } = await second;
  expect([other.named({ folders, isCut }), isCut]).toEqual([['one'], false]);
  await cutOf(finding);
});

const reads = ({ asked }: SlowDisk, folder: string): string[] =>
  asked.filter((one) => one.startsWith('readdir') && one.includes(folder));

test('in the home of a Mac nothing is read of another drive, at any level', async () => {
  const { disk, top, at, find, named } = await slowWorld(
    'code/web',
    'drive/one',
    'code/a/drive/two',
  );
  disk.onDrive(at('drive'), at('code/a/drive'));
  const all = await find({ home: top, platform: 'darwin' });
  expect([named(all), all.isCut]).toEqual([['code/web'], false]);
  expect(reads(disk, 'drive')).toEqual([]);
});

test('nor is a folder of which that cannot be told', async () => {
  const { disk, top, at, find, named } = await slowWorld('code/web', 'odd/one');
  disk.unknown(at('odd'));
  expect(named(await find({ home: top, platform: 'darwin' }))).toEqual(['code/web']);
  expect(reads(disk, 'odd')).toEqual([]);
});

test('on Linux another drive is looked into, also in the home folder', async () => {
  const { disk, top, at, find, named } = await slowWorld('drive/one');
  disk.onDrive(at('drive'));
  expect(named(await find({ home: top, platform: 'linux' }))).toEqual(['drive/one']);
});

test('and on a Mac in a folder that was chosen', async () => {
  const { disk, at, find, named } = await slowWorld('drive/one');
  disk.onDrive(at('drive'));
  expect(named(await find({ platform: 'darwin' }))).toEqual(['drive/one']);
});
