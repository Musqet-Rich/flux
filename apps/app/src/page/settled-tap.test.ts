import { expect, test, vi } from 'vitest';

import { SettledTap } from './settled-tap.ts';

const begin = () => {
  let time = 0;
  const tap = new SettledTap(() => time);
  const act = vi.fn<() => void>();
  const wait = (by: number): void => {
    time += by;
  };
  return { tap, act, wait };
};

test('nothing is taken before something was in sight, nor for half a second after', () => {
  const { tap, act, wait } = begin();
  tap.take(act);
  tap.appeared('a');
  wait(499);
  tap.take(act);
  expect(act).not.toHaveBeenCalled();
  wait(1);
  tap.take(act);
  expect(act).toHaveBeenCalledTimes(1);
  tap.appeared('b');
  tap.take(act);
  expect(act).toHaveBeenCalledTimes(1);
});

test('a finger that went down on something else, or too early, does nothing, however long it stays', () => {
  const { tap, act, wait } = begin();
  tap.appeared('a');
  wait(600);
  tap.press();
  tap.appeared('b');
  wait(600);
  tap.take(act);
  tap.appeared('c');
  tap.press();
  wait(600);
  tap.take(act);
  expect(act).not.toHaveBeenCalled();
  tap.press();
  tap.take(act);
  expect(act).toHaveBeenCalledTimes(1);
});

test('a finger that was taken away does not count for the key that comes after it', () => {
  const { tap, act, wait } = begin();
  tap.appeared('a');
  wait(600);
  tap.press();
  tap.appeared('b');
  wait(600);
  tap.forget();
  tap.take(act);
  expect(act).toHaveBeenCalledTimes(1);
});
