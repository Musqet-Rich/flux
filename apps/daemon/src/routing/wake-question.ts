import type { InboxStore } from './create-inbox-store.ts';
import type { InboxEntry } from './inbox-entry.ts';

// The entries of a manager's latest delivery (ADR 0042 § 7), for the phone rule
// (director-phone.ts): one is in flight at a time (delivery/create-delivery.ts), so its entries
// share the highest `wakeSeq` among those in flight or delivered.

const latest = (inbox: Pick<InboxStore, 'entries'>, manager: string): InboxEntry[] => {
  const bound = inbox.entries(manager, ['in_flight', 'delivered']);
  const last = Math.max(-1, ...bound.map((e) => e.wakeSeq ?? -1));
  return bound.filter((e) => e.wakeSeq === last);
};

export const wakeQuestion: { latest: typeof latest } = { latest };
