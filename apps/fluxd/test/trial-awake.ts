import type { KnownEntry } from '@flux/protocol';

import type { Tried } from './trial-ways.ts';

// How long the computer was awake from the one time to the other. Nothing if the other was before.
export const awakeBetween = (asleep: Tried['asleep'], since: number, until: number): number => {
  const slept = asleep.reduce(
    (sum, { from, to }) => sum + Math.max(0, Math.min(to, until) - Math.max(from, since)),
    0,
  );
  return Math.max(0, until - since - slept);
};

// Of each entry how long the computer was awake since the one before it.
export const awakeBefore = ({ entries, asleep }: Pick<Tried, 'entries' | 'asleep'>): number[] =>
  entries.map(({ time }: KnownEntry, at) =>
    awakeBetween(asleep, entries[at - 1]?.time ?? time, time),
  );
