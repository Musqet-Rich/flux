import { expect, test } from 'vitest';

import { contextThresholds as t } from './context-thresholds.ts';

test('thousands on screen, tokens on the wire, whole and positive only', () => {
  expect(t.toThousands(150_000)).toBe(150);
  expect(t.toThousands(149_600)).toBe(150);
  expect(t.fromThousands('200')).toBe(200_000);
  expect(t.fromThousands(' 75 ')).toBe(75_000);
  expect(t.fromThousands('')).toBeNull();
  expect(t.fromThousands('1.5')).toBeNull();
  expect(t.fromThousands('0')).toBeNull();
  expect(t.fromThousands('abc')).toBeNull();
});

// The box's own rule (protocol.md § 7 FluxSettings), checked before Save.
test('high at least 50k, red at least 120k and above high', () => {
  expect(t.problem(150_000, 300_000)).toBeNull();
  expect(t.problem(50_000, 120_000)).toBeNull();
  expect(t.problem(null, 300_000)).toBe('Enter both thresholds in thousands of tokens.');
  expect(t.problem(150_000, null)).toBe('Enter both thresholds in thousands of tokens.');
  expect(t.problem(49_000, 300_000)).toBe('Amber must be at least 50k.');
  expect(t.problem(60_000, 119_000)).toBe('Red must be at least 120k.');
  expect(t.problem(200_000, 200_000)).toBe('Red must be above amber.');
});

// ADR 0063 § 6.5: the mark that stops tool calls is above amber, not tied to red, and not judged
// for a box that does not send it.
test('the stop mark is above amber only, and skipped when the box has none', () => {
  expect(t.problem(150_000, 300_000, 200_000)).toBeNull();
  expect(t.problem(150_000, 300_000, 400_000)).toBeNull();
  expect(t.problem(150_000, 300_000)).toBeNull();
  expect(t.problem(150_000, 300_000, 150_000)).toBe('Stop tools must be above amber.');
  expect(t.problem(150_000, 300_000, null)).toBe('Enter where tools stop in thousands of tokens.');
  expect(t.problem(150_000, 140_000, 100_000)).toBe('Red must be above amber.');
});
