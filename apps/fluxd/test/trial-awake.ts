import type { KnownEntry } from '@flux/protocol';

import type { Tried } from './trial-ways.ts';

// Of each entry how long the computer was awake since the one before it.
export const awakeBefore = ({ entries, asleep }: Pick<Tried, 'entries' | 'asleep'>): number[] =>
  entries.map(({ time }: KnownEntry, at) => {
    const before = entries[at - 1]?.time ?? time;
    const slept = asleep.reduce(
      (sum, { from, to }) => sum + Math.max(0, Math.min(to, time) - Math.max(from, before)),
      0,
    );
    return time - before - slept;
  });
