import type { KnownEntry } from '@flux/protocol';

import { refusedIn } from './refused-in.ts';

// Only a Stop ends a turn for good, or that its session was deleted. Whatever fluxd cuts by itself, as for an
// update, has to go on. Left out is a turn that the agent opened by itself: it may also end that so.
export const trialStopped = (entries: readonly KnownEntry[]): string[] => {
  const meant = new Set<unknown>();
  const deleted = new Set<string>();
  const refused = refusedIn(entries);
  return entries.flatMap((one) => {
    if (one.kind === 'command' && one.body.name === 'session.stop' && !refused.has(one.body.id))
      meant.add(new Map(Object.entries(one.body.args ?? {})).get('turn'));
    if (one.kind === 'session.state' && one.body.turn?.openedBy === 'agent')
      meant.add(one.body.turn.id);
    if (one.kind === 'session.deleted' && one.session !== undefined) {
      if (one.body.deleted) deleted.add(one.session);
      else deleted.delete(one.session);
    }
    if (one.kind !== 'turn.ended' || one.body.how !== 'stopped') return [];
    return meant.has(one.body.turn) || deleted.has(one.session ?? '')
      ? []
      : [`${String(one.session)} was stopped in ${one.body.turn}, and nobody asked for that`];
  });
};
