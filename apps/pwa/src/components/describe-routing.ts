import type { KnownEvent } from '@flux/protocol';

import type { EventView } from './event-view.ts';

// The routing audit rows (ADR 0042 § 16) as one-line notes: where a child's outcome went, what a
// manager was woken with, and what went to the phone instead. The v2 calls to the operator
// (`report`, `open`, `push`, `choices`) are describe-cards.ts's. Kinds and reasons are open sets,
// so one this build does not know is shown as the box wrote it. Null for every other type.

const note = (text: string, tone: EventView['tone'] = null): EventView => ({
  kind: 'note',
  text,
  detail: undefined,
  tone,
});

const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;

export const describeRouting = (event: KnownEvent): EventView | null => {
  if (event.type === 'routed') {
    const { target, kind, waking } = event.payload;
    return note(`Routed ${kind} to manager session ${target}${waking ? '' : ' (digest)'}`);
  }
  if (event.type === 'wake') {
    const { entries, superseded } = event.payload;
    const replaced = superseded.length === 0 ? '' : `, ${superseded.length} superseded`;
    return note(`Woke for ${count(entries.length, 'report')}${replaced}`);
  }
  if (event.type === 'escalated') {
    return note(`Escalated to you: ${event.payload.reason.replaceAll('_', ' ')}`, 'warn');
  }
  return null;
};
