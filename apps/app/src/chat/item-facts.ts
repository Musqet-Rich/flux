import type { Entry, KnownEntry, QueueItem } from '@flux/protocol';
import { stamps } from '@flux/protocol';

import { isKnown } from './is-known.ts';

type Of<K extends KnownEntry['kind']> = Extract<KnownEntry, { kind: K }>;

export interface ItemFacts {
  // What the queue says of a message.
  item: (id: string) => QueueItem | undefined;
  // The report of this id, of whichever session.
  report: (id: string) => Of<'report'> | undefined;
  // What the agent said last in the turn of a report, before that.
  saidBefore: (report: Entry) => string | undefined;
}

// The version in force of each, which may not be the last to arrive.
const keep = <T extends Of<'queue'> | Of<'report'>>(all: Map<string, T>, one: T): void => {
  const before = all.get(one.body.id);
  if (before === undefined || stamps.byForce(one, before) > 0) all.set(one.body.id, one);
};

// What the entries of a session, and those beside them, say of one another.
export const itemFacts = (entries: readonly Entry[], beside: readonly KnownEntry[]): ItemFacts => {
  const items = new Map<string, Of<'queue'>>();
  const reports = new Map<string, Of<'report'>>();
  const said = new Map<Entry, string>();
  for (const one of beside) {
    if (one.kind === 'queue') keep(items, one);
    if (one.kind === 'report') keep(reports, one);
  }
  let last: Of<'msg.agent'> | undefined;
  for (const one of entries) {
    if (!isKnown(one)) continue;
    if (one.kind === 'queue') keep(items, one);
    if (one.kind === 'msg.agent') last = one;
    if (one.kind === 'report' && last !== undefined && last.body.turn === one.body.turn) {
      said.set(one, last.body.text);
    }
  }
  return {
    item: (id) => items.get(id)?.body,
    report: (id) => reports.get(id),
    saidBefore: (report) => said.get(report),
  };
};
