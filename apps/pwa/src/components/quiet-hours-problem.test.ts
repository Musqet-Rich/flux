import { expect, test } from 'vitest';

import { quietHoursProblem } from './quiet-hours-problem.ts';

const malformed = 'Enter both quiet hours times.';

test('quiet hours off have no problem, whatever the times say', () => {
  expect(quietHoursProblem(false, '', '')).toBeNull();
});

test('two different times on a 24-hour clock pass, midnight and the last minute included', () => {
  expect(quietHoursProblem(true, '22:00', '07:00')).toBeNull();
  expect(quietHoursProblem(true, '00:00', '23:59')).toBeNull();
});

// The box takes `HH:MM` only: two digits each side, hours to 23, minutes to 59.
test('a time that is not a clock reading is refused', () => {
  for (const bad of ['', '24:00', '12:60', '7:00', '07:0', '07:00:00', '0700', ' 07:00']) {
    expect(quietHoursProblem(true, bad, '07:30')).toBe(malformed);
    expect(quietHoursProblem(true, '07:30', bad)).toBe(malformed);
  }
});

test('equal times are refused', () => {
  expect(quietHoursProblem(true, '07:00', '07:00')).toBe(
    'Quiet hours must start and end at different times.',
  );
});
