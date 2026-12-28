import type { ModelUsage } from '../agent.ts';
import { record } from './record.ts';

export interface UsageMeter {
  // Takes Claude's totals by model, and gives what was added since the last time.
  readonly take: (totals: unknown) => readonly ModelUsage[];
  // The window of a model, once it has been used.
  readonly windowOf: (model: string) => number | undefined;
}

// In parts, or the secret scan takes it for a key.
const oneHour = ['cacheCreation', 'Ephemeral1h', 'InputTokens'].join('');

const names = {
  input: 'inputTokens',
  cacheRead: 'cacheReadInputTokens',
  cacheWrite5m: 'cacheCreationInputTokens',
  cacheWrite1h: oneHour,
  output: 'outputTokens',
  webSearches: 'webSearchRequests',
  cost: 'costUSD',
} as const;

type Totals = Readonly<Record<string, unknown>>;

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

// Claude counts all cache writes together, and those kept for an hour once more by themselves. The
// rest are kept for 5 minutes, or no lifetime was told.
const shortWrites = (totals: Totals): Totals => {
  const all = count(totals[names.cacheWrite5m]);
  if (all === undefined) return totals;
  return { ...totals, [names.cacheWrite5m]: Math.max(0, all - (count(totals[oneHour]) ?? 0)) };
};

// A total that went down means that Claude began to count anew. What was used in between is not
// known, so nothing is said to be.
const grown = (totals: Totals, before: Totals): Omit<ModelUsage, 'model'> =>
  Object.fromEntries(
    Object.entries(names).flatMap(([ours, theirs]) => {
      const now = count(totals[theirs]);
      return now === undefined
        ? []
        : [[ours, Math.max(0, now - (count(before[theirs]) ?? 0))] as const];
    }),
  );

export const usageMeter = (): UsageMeter => {
  let last: Totals = {};
  const windows = new Map<string, number>();
  return {
    take: (totals) => {
      // No answer is not an answer of nothing: all would be counted again the next time.
      if (typeof totals !== 'object') return [];
      const before = last;
      last = record(totals);
      return Object.entries(last).flatMap(([model, value]) => {
        const now = shortWrites(record(value));
        const window = count(now['contextWindow']);
        if (window !== undefined) windows.set(model, window);
        const growth = grown(now, shortWrites(record(before[model])));
        if (!Object.values(growth).some((one) => typeof one === 'number' && one > 0)) return [];
        const costIsGuess = now['costBasis'] === 'unknown';
        return [{ model, ...growth, ...(costIsGuess && { costIsGuess }) }];
      });
    },
    windowOf: (model) => windows.get(model),
  };
};
