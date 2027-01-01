import { expect, test, vi } from 'vitest';

import type { MathsNode } from './maths-node.ts';
import { mathsShelf } from './maths-shelf.ts';

const node = (text: string): MathsNode => ({
  name: 'math',
  attributes: {},
  words: [],
  children: [text],
});
const maker = () => vi.fn<(tex: string, isBlock: boolean) => MathsNode>((tex) => node(tex));

test('each formula is made once, in a line and in a sentence', async () => {
  const makeMaths = maker();
  const shelf = mathsShelf(() => Promise.resolve({ makeMaths }));
  expect(shelf.take('x', false)).toBeUndefined();
  shelf.prepare();
  await vi.waitFor(() => {
    expect(shelf.isReady.now()).toBe(true);
  });
  const first = shelf.take('x', false);
  expect(first).toEqual(node('x'));
  expect(shelf.take('x', false)).toBe(first);
  shelf.take('x', true);
  shelf.take('x', true);
  expect(makeMaths.mock.calls).toEqual([
    ['x', false],
    ['x', true],
  ]);
});

test('one that cannot be drawn is not tried again', async () => {
  const makeMaths = vi.fn<() => undefined>();
  const shelf = mathsShelf(() => Promise.resolve({ makeMaths }));
  shelf.prepare();
  await vi.waitFor(() => {
    expect(shelf.isReady.now()).toBe(true);
  });
  expect(shelf.take('x', false)).toBeUndefined();
  expect(shelf.take('x', false)).toBeUndefined();
  expect(makeMaths).toHaveBeenCalledTimes(1);
});

const failing = (times: number) => {
  const makeMaths = maker();
  const load = vi.fn<(again: string) => Promise<{ makeMaths: typeof makeMaths }>>();
  load.mockResolvedValue({ makeMaths });
  for (let at = 0; at < times; at += 1) load.mockRejectedValueOnce(new TypeError('offline'));
  return load;
};
const pass = (time: number): Promise<unknown> => vi.advanceTimersByTimeAsync(time);

test('what makes them is asked for once', async () => {
  const load = failing(0);
  const shelf = mathsShelf(load);
  shelf.prepare();
  shelf.prepare();
  await vi.waitFor(() => {
    expect(shelf.isReady.now()).toBe(true);
  });
  shelf.prepare();
  expect(load.mock.calls).toEqual([['']]);
});

test('if it cannot be had, it is asked for under another address, after a pause', async () => {
  vi.useFakeTimers();
  const load = failing(2);
  const shelf = mathsShelf(load);
  shelf.prepare();
  await pass(1000);
  // A whole message of formulas while the line is down.
  for (let at = 0; at < 50; at += 1) shelf.prepare();
  await pass(1999);
  expect(load.mock.calls).toEqual([['']]);
  await pass(1);
  expect(load.mock.calls).toEqual([[''], ['?again=1']]);
  // Nobody has asked since.
  await pass(60_000);
  expect(load).toHaveBeenCalledTimes(2);
  expect(shelf.isReady.now()).toBe(false);
  shelf.prepare();
  await pass(0);
  expect(load.mock.calls.at(-1)).toEqual(['?again=2']);
  expect(shelf.take('x', false)).toEqual(node('x'));
  vi.useRealTimers();
});

test('more are kept than one message can have, and the oldest go', async () => {
  const makeMaths = maker();
  const shelf = mathsShelf(() => Promise.resolve({ makeMaths }));
  shelf.prepare();
  await vi.waitFor(() => {
    expect(shelf.isReady.now()).toBe(true);
  });
  const all = Array.from({ length: 1999 }, (_, at) => `x_${String(at)}`);
  shelf.take('old', false);
  for (const tex of all) shelf.take(tex, false);
  shelf.take('old', false);
  expect(makeMaths).toHaveBeenCalledTimes(2000);
  shelf.take('new', false);
  // The first of the others has gone, and the one used again has not.
  shelf.take('old', false);
  expect(makeMaths).toHaveBeenCalledTimes(2001);
  shelf.take('x_0', false);
  expect(makeMaths).toHaveBeenCalledTimes(2002);
});
