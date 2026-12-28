import { expect, test } from 'vitest';

import { createAddressLimits } from './create-address-limits.ts';

test('so many new ones a minute from one address, and others are not affected', () => {
  let time = 0;
  const { admit } = createAddressLimits({ perMinute: 2, open: 9, now: () => time });
  expect(admit('a')).toBeDefined();
  expect(admit('a')).toBeDefined();
  expect(admit('a')).toBeUndefined();
  expect(admit('b')).toBeDefined();
  time = 59_999;
  expect(admit('a')).toBeUndefined();
  time = 60_000;
  expect(admit('a')).toBeDefined();
});

test('closing one does not make room for more in the same minute', () => {
  const { admit } = createAddressLimits({ perMinute: 1, open: 9, now: () => 0 });
  admit('a')?.();
  expect(admit('a')).toBeUndefined();
});

test('so many open at one time, however long ago they came', () => {
  let time = 0;
  const { admit } = createAddressLimits({ perMinute: 9, open: 2, now: () => time });
  const close = admit('a');
  admit('a');
  time = 120_000;
  expect(admit('a')).toBeUndefined();
  expect(admit('b')).toBeDefined();
  close?.();
  expect(admit('a')).toBeDefined();
  expect(admit('a')).toBeUndefined();
});

test('an address is forgotten once all is closed and the minute is over', () => {
  let time = 0;
  const { admit, size } = createAddressLimits({ perMinute: 9, open: 9, now: () => time });
  const [first, second] = [admit('a'), admit('a')];
  time = 60_000;
  admit('b')?.();
  first?.();
  expect(size()).toBe(2);
  second?.();
  expect(size()).toBe(1);
});
