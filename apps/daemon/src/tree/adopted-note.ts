// The box's write to a running session placed under a live manager (#226, tell-adopted.ts), and
// how a later start knows it again: a `msg.user` row does not say who wrote it, and this one is
// `self`, never a sender's work (restart-entries.ts, as the update's rows are, ADR 0048).

const head = 'Flux: you have been placed under a manager.';

// It may fold into a turn already running, so it never says to end the turn outright.
const text = (lines: string): string =>
  `${head} Your instructions said that when you answer the operator's own message your reply is the status and you need no flux_notify. That no longer applies, and nor does deciding when the phone rings: while your manager is running it decides, so your push: true is not sent and only an urgent blocked notify rings. From now on:\n\n${lines}\n\nThis message needs no reply and no report of its own. If you were idle before it, end your turn.`;

const isOwn = (row: string): boolean => row.startsWith(head);

export const adoptedNote: { text: typeof text; isOwn: typeof isOwn } = { text, isOwn };
