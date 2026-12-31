import type { KnownEntry, QueueItem } from '@flux/protocol';

import type { TrialTeam } from './trial-team.ts';

export interface Tried {
  // All that the log holds, in order.
  readonly entries: readonly KnownEntry[];
  readonly team: TrialTeam;
  // The ids of what the agents read and kept.
  readonly read: readonly string[];
  // What they reported of the turns that they finished, by the ids of what they read in them.
  readonly reported: ReadonlyMap<string, unknown>;
  // Of each message all that its agent got, by its id.
  readonly texts: ReadonlyMap<string, string>;
  // The work that went with a process.
  readonly lost: ReadonlySet<string>;
}

// One item of a queue through all of its entries.
export interface Way {
  readonly id: string;
  readonly session: string;
  readonly body: QueueItem;
  // Where in the log and when it was given first, if it was.
  readonly at: number;
  readonly time: number;
  // Where it was given last: what came back unread was given more than once.
  readonly last: number;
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
    const last = body.status === 'given' ? at : (before?.last ?? -1);
    ways.set(body.id, { id: body.id, session, body, at: first.at, time: first.time, last, was });
  }
  return [...ways.values()];
};

export const isWake = ({ body }: Way): boolean => body.from === 'flux' && body.what === 'wake';
export const isGiven = ({ body }: Way): boolean => body.status === 'given';

// Whether it deals with this one of all reports of a session, by its name or by that of a later one.
export const covers = ({ body }: Way, its: readonly string[], id: string): boolean =>
  (body.reports ?? []).some(
    (one) => one.id === id || (one.upTo === true && its.indexOf(one.id) > its.indexOf(id)),
  );

// What a manager that begins anew was told of its team in front of this message, if it was.
export const handoverIn = (text: string): string | undefined =>
  /Your team now, as `flux_read` shows it:([^]*?)\n\n\[From /u.exec(text)?.[1];
