import { A, B, C } from './message-ids.ts';

const names: Readonly<Record<string, string>> = { [A]: 'a', [B]: 'b', [C]: 'c' };

// The messages of a scenario, short enough to read.
export const letters = {
  of: (id: string): string => names[id] ?? 'strange',
  has: (id: unknown): boolean => typeof id === 'string' && id in names,
};
