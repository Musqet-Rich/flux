import type { EntryBodies, KnownEntry } from '@flux/protocol';

import type { Tried } from './trial-ways.ts';

interface Span {
  readonly from: number;
  readonly to: number;
}

// From when to when an update waited for the turns that ran, until fluxd ended for it, or was killed. The next
// fluxd holds nothing, also if it does not say what became of the update.
const spans = ({ entries, restarts }: Pick<Tried, 'entries' | 'restarts'>): Span[] => {
  const all: Span[] = [];
  let from: number | undefined;
  for (const { kind, body, time } of entries) {
    if (kind !== 'box.update') continue;
    if (body.state === 'waiting') from ??= time;
    else if (from !== undefined) {
      const since = from;
      // One of the same moment was before it: two steps can have no time between them.
      const next = restarts.find((at) => at > since) ?? time;
      all.push({ from, to: Math.min(next, time) });
      from = undefined;
    }
  }
  return all;
};

// Whether nothing begins from this on, as fluxd is about to end for an update.
const isHolding = ({ state }: EntryBodies['box.update']): boolean =>
  state === 'waiting' || state === 'restarting';

// Meanwhile nothing begins but what an agent opens by itself.
const wrong = (entries: readonly KnownEntry[]): string[] => {
  const known = new Set<string>();
  let isHeld = false;
  return entries.flatMap((one) => {
    if (one.kind === 'box.update') isHeld = isHolding(one.body);
    if (one.kind !== 'session.state') return [];
    const { turn } = one.body;
    if (!turn || known.has(turn.id)) return [];
    known.add(turn.id);
    return isHeld && turn.openedBy !== 'agent'
      ? [`${String(one.session)} begins a turn (${turn.openedBy}) while an update waits`]
      : [];
  });
};

export const trialHeld = { spans, isHolding, wrong };
