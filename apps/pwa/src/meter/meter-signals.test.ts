import { expect, test } from 'vitest';

import type { Reading } from './meter-signals.ts';
import { meterSignals } from './meter-signals.ts';

const calm: Reading = { lagMs: 10, domNodes: 1000, eventsPerSecond: 1, messages: 50, heapMb: 40 };
const { defaults, worst, levelOf } = meterSignals;

test('a value above amber is amber, above red is red, at a mark it is not yet', () => {
  const marks = { amber: 100, red: 300 };
  expect(levelOf(100, marks)).toBe('ok');
  expect(levelOf(101, marks)).toBe('amber');
  expect(levelOf(300, marks)).toBe('amber');
  expect(levelOf(301, marks)).toBe('red');
  expect(levelOf(undefined, marks)).toBe('ok');
});

test.each(meterSignals.signals.map((s) => s.name))(
  '%s alone turns the meter amber, then red',
  (name) => {
    const marks = defaults[name];
    expect(worst(calm, defaults)).toBe('ok');
    expect(worst({ ...calm, [name]: marks.amber + 1 }, defaults)).toBe('amber');
    expect(worst({ ...calm, [name]: marks.red + 1 }, defaults)).toBe('red');
  },
);

test('the worst signal wins', () => {
  const reading = { ...calm, lagMs: 500, domNodes: 20_000 };
  expect(worst(reading, defaults)).toBe('red');
  expect(worst({ ...calm, domNodes: 20_000, messages: 600 }, defaults)).toBe('amber');
});

test('a blank signal never colours the meter', () => {
  const { domNodes, eventsPerSecond, messages } = calm;
  expect(worst({ domNodes, eventsPerSecond, messages }, defaults)).toBe('ok');
});
