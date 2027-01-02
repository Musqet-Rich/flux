import { expect, test } from 'vitest';

import { moment } from './moment.ts';

test('reads what it writes, by the clock of this machine', () => {
  const time = new Date(2026, 0, 5, 8, 7).getTime();
  expect(moment.write(time)).toBe('2026-01-05 08:07');
  expect(moment.clock(time)).toBe('08:07');
  expect(moment.read(' 2026-01-05 08:07 ')).toBe(time);
});

test('without a time it is the beginning of the day', () => {
  expect(moment.read('2026-12-24')).toBe(new Date(2026, 11, 24).getTime());
});

test.each(['', 'yesterday', '24.12.2026', '2026-02-30', '2026-13-01', '2026-12-24 25:00'])(
  '%j is no moment',
  (text) => {
    expect(moment.read(text)).toBeUndefined();
  },
);
