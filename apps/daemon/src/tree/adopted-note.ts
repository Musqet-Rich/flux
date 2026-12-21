// The box's write to a running session placed under a live manager (#226, tell-adopted.ts), and
// how a later start knows it again: a `msg.user` row does not say who wrote it, and this one is
// `self`, never a sender's work (restart-entries.ts, as the update's rows are, ADR 0048).

const head = 'Flux: you have been placed under a manager.';

// It may fold into a turn already running, so it never says to end the turn outright.
const text = (lines: string): string =>
  `${head} Your instructions said that your reply is your status and no tool call is needed to end a turn. That no longer applies, and nor does deciding when the phone rings: while your manager is running it decides, so do not call flux_push. From now on:\n\n${lines}\n\nIf flux_report is not in your tools yet, it will be after your next restart; until then, end each turn with the report's status, needs and next in your reply. This message needs no reply and no report of its own. If you were idle before it, end your turn.`;

const isOwn = (row: string): boolean => row.startsWith(head);

export const adoptedNote: { text: typeof text; isOwn: typeof isOwn } = { text, isOwn };
