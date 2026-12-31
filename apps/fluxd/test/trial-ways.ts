import type { KnownEntry, QueueItem } from '@flux/protocol';

import type { TrialTeam } from './trial-team.ts';

export interface Tried {
  // All that the log holds, in order.
  readonly entries: readonly KnownEntry[];
  readonly team: TrialTeam;
  // The ids of what the agents read and kept.
  readonly read: readonly string[];
}

// One item of a queue through all of its entries.
export interface Way {
  readonly id: string;
  readonly session: string;
  readonly body: QueueItem;
  // Where in the log and when it was given first, if it was.
  readonly at: number;
  readonly time: number;
  // All that it was, one after the other.
  readonly was: readonly string[];
}

export const waysOf = ({ entries }: Tried): Way[] => {
  const ways = new Map<string, Way>();
  for (const [at, one] of entries.entries()) {
    if (one.kind !== 'queue') continue;
    const { body, session = '', time } = one;
    const before = ways.get(body.id);
    const was = before ? before.was.concat(body.status) : [body.status];
    const first = before?.was.includes('given') === true ? before : { at, time };
    ways.set(body.id, { id: body.id, session, body, at: first.at, time: first.time, was });
  }
  return [...ways.values()];
};

export const isWake = ({ body }: Way): boolean => body.from === 'flux' && body.what === 'wake';
export const isGiven = ({ body }: Way): boolean => body.status === 'given';
