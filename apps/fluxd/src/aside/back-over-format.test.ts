// @full-writes
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { cutOff } from '../../test/cut-off.ts';
import { filesOf, type PlainBox, plainBox } from '../../test/plain-box.ts';

// A version that raised `rcFormat` was in force, and the operator went back. Whatever was cut off, and
// wherever: no new box, and nothing of either box is lost.

beforeEach(() => {
  vi.spyOn(fs, 'fsyncSync').mockReturnValue();
  syncBuiltinESMExports();
});
afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
});

type Files = Record<string, string>;
const kept = { 'data/worktrees/one/.git': 'gitdir', 'data/files/letter.txt': 'a letter' };
const old = filesOf('old', '1\n');
const later = filesOf('later', '2\n');

// A start of the later version, and one of the version before after `fluxd update --back`.
const laterStart = (box: PlainBox): string[] => box.start({ isBack: false, own: 2 });
const startAfterBack = (box: PlainBox): string[] => box.start({ isBack: true, own: 1 });

const placed = async (...files: readonly Files[]): Promise<PlainBox> => {
  const box = await plainBox();
  box.put(Object.assign({}, kept, ...files) as Files);
  return box;
};
const updated = (): Promise<PlainBox> => placed(later, filesOf('old', '1\n', 'data.aside-1'));

test('the box from before comes back, and the later one is set aside', async () => {
  const box = await placed(old);
  laterStart(box);
  box.put(later);
  expect(startAfterBack(box)).toEqual([
    expect.stringMatching(
      /^the version that you went back from .*data\.aside-1 is back in .*data\. .*set aside in .*data\.aside-2, and none of it is deleted\. .*removed since .*may be in again.*`fluxd members`/u,
    ),
  ]);
  const both = { ...kept, ...old, ...filesOf('later', '2\n', 'data.aside-2') };
  expect(box.files()).toEqual(both);
  expect(startAfterBack(box)).toEqual([]);
  expect(box.files()).toEqual(both);
});

const steps = Array.from({ length: 60 }, (_, at) => at + 1);

test('there are no more steps than are tried here', async () => {
  const [first, second] = [await placed(old), await updated()];
  const counts = [cutOff(() => laterStart(first)), cutOff(() => startAfterBack(second))];
  expect(Math.min(...counts)).toBeGreaterThan(20);
  expect(Math.max(...counts)).toBeLessThanOrEqual(steps.length);
});

test.each(steps)('the later one is cut off at step %i of its first start', async (step) => {
  const box = await placed(old);
  cutOff(() => laterStart(box), step);
  startAfterBack(box);
  expect(box.files()).toEqual({ ...kept, ...old });
});

test.each(steps)('the start after going back is cut off at step %i', async (step) => {
  const box = await updated();
  cutOff(() => startAfterBack(box), step);
  startAfterBack(box);
  expect(box.files()).toEqual({ ...kept, ...old, ...filesOf('later', '2\n', 'data.aside-2') });
});

// Whether all was moved by the time it was cut off, and what the next start says then.
const cutOffAt = async (step: number): Promise<{ isMoved: boolean; said: string }> => {
  const box = await updated();
  cutOff(() => startAfterBack(box), step);
  const files = box.files();
  const isMoved = files['data/key'] === old['data/key'] && files['data/moving'] === undefined;
  return { isMoved, said: startAfterBack(box).join() };
};

test('the start after one that was cut off says who may be a member again', async () => {
  const all = await Promise.all(steps.map((step) => cutOffAt(step)));
  const toSay = all.filter(({ isMoved }) => !isMoved).map(({ said }) => said);
  expect(toSay.length).toBeGreaterThan(20);
  const words = /is back in .*removed since may be in again\. `fluxd members` shows them\.$/u;
  expect(toSay.filter((said) => !words.test(said))).toEqual([]);
}, 30_000);

test.each(steps)('the later one is cut off and the other too, both at step %i', async (step) => {
  const box = await placed(old);
  cutOff(() => laterStart(box), step);
  cutOff(() => startAfterBack(box), step);
  startAfterBack(box);
  expect(box.files()).toEqual({ ...kept, ...old });
});

const refusalOf = (act: () => unknown): string => {
  try {
    act();
  } catch (error) {
    return String(error);
  }
  return '';
};

test('a start of the older version that nobody went back to changes nothing', async () => {
  const box = await updated();
  const before = box.files();
  expect(refusalOf(() => box.start())).toContain('written by a later candidate');
  expect(box.files()).toEqual(before);
});

test.each<[string, Files]>([
  ['nothing was set aside', {}],
  ['what was set aside is of another format', filesOf('oldest', '0\n', 'data.aside-1')],
])('later data stays where it is if %s', async (_, aside) => {
  const box = await placed(later, aside);
  const before = box.files();
  expect(refusalOf(() => startAfterBack(box))).toContain('written by a later candidate');
  expect(box.files()).toEqual(before);
});

test('no new box begins beside one that cannot come back', async () => {
  const box = await placed(filesOf('oldest', '0\n', 'data.aside-1'), { 'data/data-format': '2\n' });
  const before = box.files();
  expect(refusalOf(() => startAfterBack(box))).toContain('written by a later candidate');
  expect(box.files()).toEqual(before);
});

test('where there was never a box, the version before begins one', async () => {
  const box = await placed({ 'data/data-format': '2\n' });
  expect(startAfterBack(box)).toEqual([]);
  expect(box.files()).toEqual({ ...kept, 'data/data-format': '1\n' });
});
