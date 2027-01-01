import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { slowWorld, type SlowWorld } from '../../test/slow-world.ts';

// Several ways to one folder, several searches at once, and a folder whose repo is elsewhere.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const reads = ({ disk }: SlowWorld): string[] =>
  disk.asked.filter((one) => one.startsWith('readdir'));
const readsOf = (world: SlowWorld, name: string): number =>
  reads(world).filter((one) => one === `readdir ${world.at(name)}`).length;

// By the link the last repo is at level 4, and by `code` too deep.
const twoWays = async (): Promise<SlowWorld> => {
  const world = await slowWorld('code/near', 'code/deep/x/y/z');
  symlinkSync(world.at('code/deep'), world.at('alias'));
  return world;
};

test.each([
  ['the longer way', 'realpath', 'alias'],
  ['the shorter way', 'readdir', 'code'],
])('a folder that %s comes to first has all its repos', async (_, read, later) => {
  const world = await twoWays();
  const { disk, at, find, named } = world;
  const last = `${read} ${at(later)}`;
  disk.hang(last, `readdir ${at('code/deep')}`);
  const finding = find();
  await disk.settled();
  expect(readsOf(world, 'code/deep')).toBe(1);
  // Now the other way comes to it as well, while the look into it is open.
  disk.answer(last);
  await disk.settled();
  expect(readsOf(world, 'code/deep')).toBe(1);
  disk.answer();
  const all = await finding;
  expect([named(all).toSorted(), all.isCut]).toEqual([['code/deep/x/y/z', 'code/near'], false]);
});

test('a folder that several links lead to is gone through once', async () => {
  const world = await slowWorld('code/one', 'code/two');
  const links = ['a', 'b', 'c', 'd'];
  for (const name of links) symlinkSync(world.at('code'), world.at(name));
  const all = await world.find();
  expect(world.named(all)).toEqual(['code/one', 'code/two']);
  expect(reads(world)).toHaveLength(4);
});

test('many folders right below the top are not gone through for each look', async () => {
  const world = await slowWorld();
  const many = 2000;
  for (let at = 0; at < many; at += 1) mkdirSync(world.at(String(at)));
  const asked = vi.spyOn(world.disk.looks, 'hasRoomFor');
  expect(await world.find()).toEqual({ folders: [], isCut: false });
  expect(reads(world)).toHaveLength(1 + many);
  expect(asked.mock.calls.length).toBeLessThan(3 * many);
});

const many = ['a', 'b', 'c', 'd', 'e', 'f'];

test('a search with much to do leaves the next free read to one that has none', async () => {
  const world = await slowWorld(...many);
  const { disk, at, find } = world;
  const other = await slowWorld('one', 'two/three');
  disk.hang(...many.map((name) => at(name)));
  const ending = new AbortController();
  const whole = find({ isWhole: true, signal: ending.signal });
  await disk.settled();
  const list = other.find({ looks: disk.looks });
  await disk.settled();
  expect(disk.asked).not.toContain(`readdir ${other.top}`);
  const open = many.find((name) => readsOf(world, name) === 1);
  disk.answer(at(String(open)));
  // The first one still waits for two, and the time stands still.
  const { folders, isCut } = await list;
  expect([other.named({ folders, isCut }), isCut]).toEqual([['one', 'two/three'], false]);
  ending.abort();
  await whole;
});

test('of two searches that have no read, none keeps the other from the last one', async () => {
  const { disk, at, find } = await slowWorld(...many);
  disk.hang(at('a'), at('b'));
  const ending = new AbortController();
  const ended = find({ signal: ending.signal });
  await disk.settled();
  ending.abort();
  await ended;
  const others = [await slowWorld('one'), await slowWorld('two')];
  const all = await Promise.all(others.map((one) => one.find({ looks: disk.looks })));
  expect(all.map(({ folders, isCut }) => [folders.length, isCut])).toEqual([
    [1, false],
    [1, false],
  ]);
});

test('a free read that is left to a search which only joins an open one goes on to the next', async () => {
  const world = await slowWorld('a', 'b', 'c', 'd');
  const { disk, top, at, find, named } = world;
  disk.hang(at('a'), at('b'), at('c'));
  const first = find();
  await disk.settled();
  disk.hang(top);
  const others = [find(), find()];
  // One of the others takes this read for the top, which hangs now, and the last one waits.
  disk.answer(at('c'));
  await disk.settled();
  expect(readsOf(world, 'd')).toBe(0);
  // This one is left to the last, which joins the look at the top.
  disk.answer(at('b'));
  await disk.settled();
  expect(readsOf(world, 'd')).toBe(1);
  await vi.advanceTimersByTimeAsync(5000);
  expect(named(await first)).toEqual(['b', 'c', 'd']);
  await Promise.all(others);
});

test('a read that is only slow is waited for, though another search left it', async () => {
  const world = await slowWorld('slow/one');
  const { disk, at, find, named } = world;
  disk.hang(at('slow'));
  const ending = new AbortController();
  const ended = find({ signal: ending.signal });
  await disk.settled();
  ending.abort();
  await ended;
  const finding = find();
  await disk.settled();
  disk.answer();
  const all = await finding;
  expect([named(all), all.isCut]).toEqual([['slow/one'], false]);
  expect(readsOf(world, 'slow')).toBe(1);
});

// A folder in the home of a Mac whose `.git` is a file that names this.
const withFile = async (named: (world: SlowWorld) => string): Promise<SlowWorld> => {
  const world = await slowWorld('code/web', 'drive/repo');
  mkdirSync(world.at('code/wt'));
  writeFileSync(world.at('code/wt/.git'), `gitdir: ${named(world)}\n`);
  return world;
};
const asMac = ({ top }: SlowWorld): object => ({ home: top, platform: 'darwin' });

test('in the home of a Mac nothing outside is asked about, whatever the file of a worktree names', async () => {
  const outside = await slowWorld('repo');
  const world = await withFile(() => join(outside.top, 'repo/.git/worktrees/wt'));
  expect(world.named(await world.find(asMac(world)))).toEqual(['code/web', 'drive/repo']);
  expect(world.disk.asked.filter((one) => one.includes(outside.top))).toEqual([]);
});

test('nor by way of a link in it', async () => {
  const outside = await slowWorld('repo');
  const world = await withFile(({ at }) => at('link/repo/.git/worktrees/wt'));
  symlinkSync(outside.top, world.at('link'));
  await world.find(asMac(world));
  const byLink = world.disk.asked.filter((one) => one.includes(world.at('link')));
  expect(byLink).toEqual([`lstat ${world.at('link')}`]);
});

test('nor on another drive in it', async () => {
  const world = await withFile(({ at }) => at('drive/repo/.git/worktrees/wt'));
  const { disk, at, find, named } = world;
  disk.onDrive(at('drive'));
  expect(named(await find(asMac(world)))).toEqual(['code/web']);
  // It is come to twice, as a folder and by that file.
  const onDrive = disk.asked.filter((one) => one.includes(at('drive')));
  expect(onDrive).toEqual([`lstat ${at('drive')}`, `lstat ${at('drive')}`]);
});

test('nor in a folder of it that the Mac asks the person about', async () => {
  const world = await withFile(({ at }) => at('Documents/own'));
  mkdirSync(world.at('Documents/own'), { recursive: true });
  expect(world.named(await world.find(asMac(world)))).toEqual(['code/web', 'drive/repo']);
  expect(world.disk.asked.filter((one) => one.includes('Documents'))).toEqual([]);
});

test('but a repo whose own files are in a hidden folder of it is found', async () => {
  const world = await withFile(({ at }) => at('.store/own'));
  mkdirSync(world.at('.store/own'), { recursive: true });
  expect(world.named(await world.find(asMac(world)))).toContain('code/wt');
});

test('a repo whose own files are elsewhere in that home is found, and a worktree is none', async () => {
  const world = await withFile(({ at }) => at('store/own'));
  mkdirSync(world.at('store/own'), { recursive: true });
  expect(world.named(await world.find(asMac(world)))).toContain('code/wt');
  writeFileSync(world.at('store/own/commondir'), '../..\n');
  expect(world.named(await world.find(asMac(world)))).not.toContain('code/wt');
});
