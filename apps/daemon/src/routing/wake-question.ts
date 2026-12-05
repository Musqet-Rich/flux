import type { InboxStore } from './create-inbox-store.ts';

// § 19's exception for a `chain` manager (ADR 0042): its turn's question is not a repeat when the
// wake that started the turn carried a new, non-repeat question from below. That wake is the
// manager's latest delivery (one is in flight at a time, delivery/create-delivery.ts): its
// entries share the highest `wakeSeq` among those in flight or delivered. A question is an `ask`,
// or a waking `blocked` or `needs` (a child's repeat is digest, so it never counts).

const questions = new Set(['ask', 'blocked', 'needs']);

const carried = (inbox: Pick<InboxStore, 'entries'>, manager: string): boolean => {
  const bound = inbox.entries(manager, ['in_flight', 'delivered']);
  const last = Math.max(-1, ...bound.map((e) => e.wakeSeq ?? -1));
  return bound.some((e) => e.wakeSeq === last && e.waking && questions.has(e.kind));
};

export const wakeQuestion: { carried: typeof carried } = { carried };
