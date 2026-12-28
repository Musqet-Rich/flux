import { expect, test } from 'vitest';

import { clocks } from './clocks.ts';

test('does what falls due in order, also what that sets off, and not what was called off', () => {
  const clock = clocks.manual(1000);
  const done: string[] = [];
  const note = (name: string) => (): void => {
    done.push(`${name} ${String(clock.now())}`);
  };
  clock.after(30, note('late'));
  clock.after(10, () => {
    note('first')();
    clock.after(5, note('set off'));
  });
  clock.after(10, note('second'));
  const callOff = clock.after(20, note('never'));
  callOff();
  clock.pass(29);
  expect(done).toEqual(['first 1010', 'second 1010', 'set off 1015']);
  clock.pass(1);
  expect(done.at(-1)).toBe('late 1030');
  expect(clock.now()).toBe(1030);
});

test('the real one can be called off too', async () => {
  const { promise, resolve } = Promise.withResolvers<string>();
  const callOff = clocks.real.after(0, () => {
    resolve('called off');
  });
  callOff();
  clocks.real.after(1, () => {
    resolve('due');
  });
  await expect(promise).resolves.toBe('due');
  expect(clocks.real.now()).toBeGreaterThan(clocks.manual(0).now());
});
