import { expect, test } from 'vitest';

import { usageMeter } from './usage-meter.ts';

const all = {
  inputTokens: 10,
  cacheReadInputTokens: 20,
  cacheCreationInputTokens: 70,
  [['cacheCreation', 'Ephemeral1h', 'InputTokens'].join('')]: 40,
  outputTokens: 50,
  webSearchRequests: 1,
  costUSD: 0.5,
};

test('every count goes under its own name, and only what was added is given', () => {
  const meter = usageMeter();
  expect(meter.take({ large: all })).toEqual([
    {
      model: 'large',
      input: 10,
      cacheRead: 20,
      cacheWrite5m: 30,
      cacheWrite1h: 40,
      output: 50,
      webSearches: 1,
      cost: 0.5,
    },
  ]);
  expect(meter.take({ large: all })).toEqual([]);
  const later = { large: all, small: { inputTokens: 5, costBasis: 'unknown' } };
  expect(meter.take(later)).toEqual([{ model: 'small', input: 5, costIsGuess: true }]);
});

test('totals that began anew are never counted below nothing', () => {
  const meter = usageMeter();
  meter.take({ large: { inputTokens: 100 } });
  expect(meter.take({ large: { inputTokens: 10 } })).toEqual([]);
  expect(meter.take({ large: { inputTokens: 15 } })).toEqual([{ model: 'large', input: 5 }]);
  meter.take({});
  expect(meter.take({ large: { inputTokens: 7 } })).toEqual([{ model: 'large', input: 7 }]);
});

test('totals that are missing or strange do not make the next ones count twice', () => {
  const meter = usageMeter();
  meter.take({ large: { inputTokens: 100 } });
  expect(meter.take('no answer')).toEqual([]);
  expect(meter.take({ large: { inputTokens: 110 } })).toEqual([{ model: 'large', input: 10 }]);
  const strange = { a: 7, b: null, c: { inputTokens: 'many', outputTokens: -1 } };
  expect(meter.take(strange)).toEqual([]);
});

test('the window of a model is known once it was used', () => {
  const meter = usageMeter();
  expect(meter.windowOf('large')).toBeUndefined();
  meter.take({ large: { contextWindow: 200_000 } });
  expect(meter.windowOf('large')).toBe(200_000);
  meter.take({ large: { inputTokens: 1 } });
  expect(meter.windowOf('large')).toBe(200_000);
});

test('writes kept for 5 minutes are what was added to all, less those kept for an hour', () => {
  const [every, hour] = Object.keys(all).filter((name) => name.startsWith('cacheCreation'));
  const written = (inAll: number, forAnHour: number): object => ({
    large: { [String(every)]: inAll, [String(hour)]: forAnHour },
  });
  const meter = usageMeter();
  expect(meter.take(written(10, 40))).toMatchObject([{ cacheWrite5m: 0, cacheWrite1h: 40 }]);
  expect(meter.take(written(70, 40))).toMatchObject([{ cacheWrite5m: 30, cacheWrite1h: 0 }]);
  expect(meter.take(written(100, 50))).toMatchObject([{ cacheWrite5m: 20, cacheWrite1h: 10 }]);
  // Those kept for an hour are not told this time.
  expect(meter.take({ large: { [String(every)]: 110 } })).toEqual([
    { model: 'large', cacheWrite5m: 10 },
  ]);
});

test('a count that went down is 0 beside one that grew, and one that is no count is left out', () => {
  const meter = usageMeter();
  meter.take({ large: { inputTokens: 100, outputTokens: 1 } });
  const later = { inputTokens: 10, outputTokens: 5, costUSD: -1, webSearchRequests: Infinity };
  expect(meter.take({ large: later })).toStrictEqual([{ model: 'large', input: 0, output: 4 }]);
});

test.each([null, undefined, [], 'none', { large: 7 }, { large: null }])(
  'an answer of the form %j leaves the last totals as they were',
  (strange) => {
    const meter = usageMeter();
    meter.take({ large: { inputTokens: 100 } });
    expect(meter.take(strange)).toEqual([]);
    expect(meter.take({ large: { inputTokens: 110 } })).toEqual([{ model: 'large', input: 10 }]);
  },
);

test('a count that is missing once goes on from its last total', () => {
  const meter = usageMeter();
  meter.take({ large: { inputTokens: 100, outputTokens: 10 } });
  expect(meter.take({ large: { outputTokens: 11 } })).toStrictEqual([
    { model: 'large', output: 1 },
  ]);
  expect(meter.take({ large: { inputTokens: 105, outputTokens: 11 } })).toStrictEqual([
    { model: 'large', input: 5, output: 0 },
  ]);
});

test('after a resume the first totals count nothing, whenever they come', () => {
  const meter = usageMeter(true);
  expect(meter.take(null)).toEqual([]);
  expect(meter.take({ large: { outputTokens: 10 } })).toEqual([]);
  expect(meter.take({ large: { inputTokens: 1200, outputTokens: 12 } })).toStrictEqual([
    { model: 'large', output: 2 },
  ]);
  expect(meter.take({ large: { inputTokens: 1300 }, small: { inputTokens: 5 } })).toEqual([
    { model: 'large', input: 100 },
    { model: 'small', input: 5 },
  ]);
});
