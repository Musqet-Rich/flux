import type { ModelUsage } from '../agent.ts';
import { record } from '../record.ts';

export interface PiUsage {
  // Takes what one answer used, or a summary.
  readonly add: (model: string, usage: unknown) => void;
  // All since the last time.
  readonly take: () => readonly ModelUsage[];
}

type Counts = Omit<ModelUsage, 'model'>;

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

// Pi has 0 for what it was not told. So a cost of 0 can be a price that nobody gave it, and an answer
// with no tokens at all is one that never came.
const countsIn = (usage: unknown): Counts => {
  const all = record(usage);
  const [input, output] = [count(all['input']), count(all['output'])];
  const [cacheRead, written] = [count(all['cacheRead']), count(all['cacheWrite'])];
  const cacheWrite1h = count(all['cacheWrite1h']);
  const cost = count(record(all['cost'])['total']);
  if (![input, output, cacheRead, written].some((one) => one !== undefined && one > 0)) return {};
  return {
    ...(input !== undefined && { input }),
    ...(output !== undefined && { output }),
    ...(cacheRead !== undefined && { cacheRead }),
    ...(written !== undefined && { cacheWrite5m: Math.max(0, written - (cacheWrite1h ?? 0)) }),
    ...(cacheWrite1h !== undefined && { cacheWrite1h }),
    ...(cost !== undefined && cost > 0 && { cost }),
  };
};

const names = ['input', 'output', 'cacheRead', 'cacheWrite5m', 'cacheWrite1h', 'cost'] as const;

const sum = (one: Counts, other: Counts): Counts =>
  Object.fromEntries(
    names.flatMap((name) => {
      const [a, b] = [one[name], other[name]];
      return a === undefined && b === undefined ? [] : [[name, (a ?? 0) + (b ?? 0)] as const];
    }),
  );

export const piUsage = (): PiUsage => {
  let used = new Map<string, Counts>();
  return {
    add: (model, usage) => {
      const counts = countsIn(usage);
      if (Object.keys(counts).length > 0) used.set(model, sum(used.get(model) ?? {}, counts));
    },
    take: () => {
      const all = Array.from(used, ([model, counts]): ModelUsage => ({ model, ...counts }));
      used = new Map();
      return all;
    },
  };
};
