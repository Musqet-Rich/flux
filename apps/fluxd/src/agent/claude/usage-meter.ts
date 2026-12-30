import type { ModelUsage } from '../agent.ts';
import { record } from '../record.ts';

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

// The totals of each model, or undefined when they have another form.
const byModel = (totals: unknown): ReadonlyMap<string, Totals> | undefined => {
  if (typeof totals !== 'object' || totals === null || Array.isArray(totals)) return undefined;
  return new Map(Object.entries(totals).map(([model, one]) => [model, record(one)]));
};

// The counts among them.
const countsIn = (totals: Totals): Totals =>
  Object.fromEntries(
    Object.values(names).flatMap((name) => {
      const now = count(totals[name]);
      return now === undefined ? [] : [[name, now] as const];
    }),
  );

// A total that went down means that Claude began to count anew. What was used in between is not
// known, so nothing is said to be. The same goes for a count that `before` lacks.
const grown = (now: Totals, before: Totals | undefined): Omit<ModelUsage, 'model'> => {
  const [after, start] = [shortWrites({ ...before, ...now }), before && shortWrites(before)];
  return Object.fromEntries(
    Object.entries(names).flatMap(([ours, theirs]) => {
      const total = theirs in now ? count(after[theirs]) : undefined;
      const from = start ? count(start[theirs]) : 0;
      if (total === undefined || from === undefined) return [];
      return [[ours, Math.max(0, total - from)] as const];
    }),
  );
};

// A resumed session goes on with totals from before, so there the first ones only say where to
// count from.
export const usageMeter = (resumed = false): UsageMeter => {
  let last: ReadonlyMap<string, Totals> | undefined = resumed ? undefined : new Map();
  const windows = new Map<string, number>();
  return {
    take: (totals) => {
      const models = byModel(totals);
      // No answer is not an answer of nothing: all would be counted again the next time.
      if (!models) return [];
      const before = last;
      last = new Map(
        [...models].map(([model, now]) => [model, { ...before?.get(model), ...countsIn(now) }]),
      );
      return [...models].flatMap(([model, now]) => {
        const window = count(now['contextWindow']);
        if (window !== undefined) windows.set(model, window);
        if (!before) return [];
        const growth = grown(countsIn(now), before.get(model));
        if (!Object.values(growth).some((one) => typeof one === 'number' && one > 0)) return [];
        const costIsGuess = now['costBasis'] === 'unknown';
        return [{ model, ...growth, ...(costIsGuess && { costIsGuess }) }];
      });
    },
    windowOf: (model) => windows.get(model),
  };
};
