import { folderFiles } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { bytesOfLength, HandBoxFile } from '../../test/hand-box-file.ts';
import { HandKeep } from '../../test/hand-keep.ts';
import type { Download } from './downloads.ts';
import { Downloads } from './downloads.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const { part } = folderFiles.limits;
const place = { box: 'box-1', path: 'july/film.mov' };
const wanted = { ...place, name: 'film.mov', size: 5 };
const second = { ...place, path: 'second', name: 'second' };

const start = ({ length = part * 6 + 3, needsPress = false } = {}) => {
  const file = new HandBoxFile(bytesOfLength(length));
  const device = new HandKeep(needsPress);
  const { hold, keep } = device;
  const downloads = new Downloads({ read: () => file.read, hold, keep });
  const now = (of = place): Download | undefined => downloads.now().get(Downloads.keyOf(of));
  return { file, device, downloads, now };
};
const pass = (time: number): Promise<unknown> => vi.advanceTimersByTimeAsync(time);
const contentOf = async ({ saved }: HandKeep): Promise<Uint8Array[]> =>
  Promise.all(saved.map(async ({ blob }) => new Uint8Array(await blob.arrayBuffer())));

test('a file goes to the device whole, says how far it is, and nothing of it stays', async () => {
  const { file, device, downloads, now } = start();
  downloads.start(wanted);
  expect(now()).toMatchObject({ state: 'queued', has: 0 });
  expect(downloads.isBusy).toBe(true);
  await pass(150);
  const { length: size } = file.content;
  expect(now()).toEqual({ state: 'going', has: part, size, version: 'v1' });
  await pass(2000);
  expect(now()).toMatchObject({ state: 'done', has: size });
  expect(device.saved).toMatchObject([{ name: 'film.mov' }]);
  expect(await contentOf(device)).toEqual([file.content]);
  expect(device.sizes).toEqual([size]);
  expect(downloads.isBusy).toBe(false);
  expect(device.held).toBe(0);
});

test('the device has time to read a file before it goes from here', async () => {
  const { device, downloads, now } = start({ length: 3 });
  downloads.start(wanted);
  await pass(110);
  expect(now()?.state).toBe('done');
  expect(device.held).toBe(1);
  await pass(1000);
  expect(device.held).toBe(0);
});

test('an empty file is a file too', async () => {
  const { device, downloads } = start({ length: 0 });
  downloads.start(wanted);
  await pass(200);
  expect(await contentOf(device)).toEqual([new Uint8Array()]);
});

test('a second press does nothing, and another file waits for its turn', async () => {
  const { file, device, downloads, now } = start();
  downloads.start(wanted);
  downloads.start(wanted);
  downloads.start(second);
  await pass(150);
  expect(now(second)?.state).toBe('queued');
  await pass(5000);
  expect(device.saved.map(({ name }) => name)).toEqual(['film.mov', 'second']);
  expect(file.asked.filter((from) => from === 0)).toHaveLength(2);
});

test('a stopped one is gone, and so is what was here of it; pressed again it begins anew', async () => {
  const { device, downloads, now } = start();
  downloads.start(wanted);
  await pass(150);
  expect(device.held).toBe(1);
  downloads.stop(place);
  expect(now()).toBeUndefined();
  await pass(5000);
  expect([device.held, device.saved]).toEqual([0, []]);
  downloads.start(wanted);
  await pass(5000);
  expect(device.saved).toHaveLength(1);
});

test('one that is stopped while the browser looks for a place leaves nothing', async () => {
  const { file, device, now } = start();
  const { promise, resolve } = Promise.withResolvers<true>();
  const downloads = new Downloads({
    read: () => file.read,
    hold: async (size) => {
      await promise;
      return device.hold(size);
    },
    keep: device.keep,
  });
  downloads.start(wanted);
  await pass(150);
  downloads.stop(place);
  resolve(true);
  await pass(5000);
  expect([device.sizes.length, device.held, now()]).toEqual([1, 0, undefined]);
});

test('a box that does not answer is asked again, from where it was', async () => {
  const { file, device, downloads, now } = start();
  downloads.start(wanted);
  await pass(250);
  file.refusals.push(...Array.from({ length: 4 }, () => 'no_answer'));
  await pass(300);
  expect(now()).toMatchObject({ state: 'waits', has: part * 3 });
  const before = file.asked.length;
  await pass(20_000);
  expect(file.asked[before]).toBe(part * 3);
  expect(await contentOf(device)).toEqual([file.content]);
});

test('one that waits lets the others go first', async () => {
  const { file, device, downloads } = start({ length: 3 });
  file.refusals.push('away');
  downloads.start(wanted);
  downloads.start(second);
  await pass(8000);
  expect(device.saved.map(({ name }) => name)).toEqual(['second', 'film.mov']);
});

test('a file that changes on the way begins once more, and nothing is mixed', async () => {
  const { file, device, downloads, now } = start();
  downloads.start(wanted);
  await pass(250);
  file.content = bytesOfLength(part * 5, 13);
  file.version = 'v2';
  await pass(5000);
  expect(now()).toMatchObject({ state: 'done', version: 'v2' });
  expect(await contentOf(device)).toEqual([file.content]);
  await pass(5000);
  expect(device.held).toBe(0);
});

test('a file that keeps changing is not taken, and may be tried again', async () => {
  const { file, device, downloads, now } = start();
  let turn = 0;
  vi.spyOn(file, 'part', 'get').mockImplementation(() => {
    turn += 1;
    file.version = `v${String(turn)}`;
    return part;
  });
  downloads.start(wanted);
  await pass(5000);
  expect(now()).toMatchObject({ state: 'failed', code: 'changed' });
  expect([device.held, device.saved]).toEqual([0, []]);
  vi.restoreAllMocks();
  downloads.start(wanted);
  await pass(5000);
  expect(now()?.state).toBe('done');
});

test('one that is gone midway says so, and leaves nothing', async () => {
  const { file, device, downloads, now } = start();
  downloads.start(wanted);
  await pass(250);
  file.refusals.push('not_found');
  await pass(5000);
  expect(now()).toMatchObject({ state: 'failed', code: 'not_found' });
  expect(device.held).toBe(0);
});

test('a browser that has no place for it says so before the rest is asked for', async () => {
  const { file, device, downloads, now } = start();
  device.hasPlace = false;
  downloads.start(wanted);
  await pass(5000);
  expect(now()).toMatchObject({ state: 'failed', code: 'no_place', size: file.content.length });
  expect(file.asked).toEqual([0]);
});

test.each([
  ['no_room', new DOMException('full', 'QuotaExceededError')],
  ['not_kept', new TypeError('closed')],
])('%s: a part that cannot be kept ends it', async (code, fault) => {
  const { device, downloads, now } = start();
  device.fault = fault;
  downloads.start(wanted);
  await pass(5000);
  expect(now()).toMatchObject({ state: 'failed', code });
  expect(device.held).toBe(0);
});

test('where a press is needed it waits for one, and for another if the person left it', async () => {
  const { device, downloads, now } = start({ needsPress: true });
  await downloads.save(place);
  downloads.start(wanted);
  await pass(5000);
  expect(now()?.state).toBe('ready');
  downloads.start(wanted);
  expect([now()?.state, downloads.isBusy, device.saved]).toEqual(['ready', false, []]);
  device.isTaken = false;
  await downloads.save(place);
  expect(now()?.state).toBe('ready');
  device.isTaken = true;
  await downloads.save(place);
  expect(now()?.state).toBe('done');
  expect(device.saved).toHaveLength(1);
  await pass(5000);
  expect(device.held).toBe(0);
});

test('a second press while the device asks where to does not ask again', async () => {
  const { device, downloads, now } = start({ needsPress: true });
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const ask = vi.spyOn(device.keep, 'ask').mockReturnValue(promise);
  downloads.start(wanted);
  await pass(5000);
  const both = [downloads.save(place), downloads.save(place)];
  resolve(true);
  await Promise.all(both);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(now()?.state).toBe('done');
});
