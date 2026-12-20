import { expect, test } from 'vitest';

import type { SyncStorage } from '../browser-storage.ts';
import { meterSignals } from './meter-signals.ts';
import { meterThresholds } from './meter-thresholds.ts';

const memory = (
  initial: Record<string, string> = {},
): SyncStorage & { map: Map<string, string> } => {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
};

test('nothing stored reads as the defaults', () => {
  expect(meterThresholds.create(memory()).current.value).toEqual(meterSignals.defaults);
});

test('a set pair is current at once and kept for the next page', () => {
  const storage = memory();
  const thresholds = meterThresholds.create(storage);
  expect(thresholds.set('lagMs', { amber: 50, red: 80 })).toBeNull();
  expect(thresholds.current.value.lagMs).toEqual({ amber: 50, red: 80 });
  expect(meterThresholds.create(storage).current.value.lagMs).toEqual({ amber: 50, red: 80 });
});

test.each([
  [{ amber: 50, red: 50 }, 'Red must be above amber.'],
  [{ amber: 0, red: 50 }, 'Amber must be above 0.'],
  [{ amber: Number.NaN, red: 50 }, 'Enter a number.'],
])('a refused pair %j changes nothing', (marks, problem) => {
  const storage = memory();
  const thresholds = meterThresholds.create(storage);
  expect(thresholds.set('heapMb', marks)).toBe(problem);
  expect(thresholds.current.value.heapMb).toEqual(meterSignals.defaults.heapMb);
  expect(storage.map.size).toBe(0);
});

test('stored junk, or a pair that is not valid, reads as the default', () => {
  const key = meterThresholds.storageKey;
  expect(meterThresholds.create(memory({ [key]: '{' })).current.value).toEqual(
    meterSignals.defaults,
  );
  expect(meterThresholds.create(memory({ [key]: 'null' })).current.value).toEqual(
    meterSignals.defaults,
  );
  const stored = JSON.stringify({ lagMs: { amber: 9, red: 3 }, messages: { amber: 1, red: 2 } });
  const current = meterThresholds.create(memory({ [key]: stored })).current.value;
  expect(current.lagMs).toEqual(meterSignals.defaults.lagMs);
  expect(current.messages).toEqual({ amber: 1, red: 2 });
});
