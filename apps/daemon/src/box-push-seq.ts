// The seq of a box push (box-push.ts), one about no single event, in `push_pending`: below every
// event's seq, so a box push never replaces an event's row, and one per session, so the next
// replaces the last.
export const boxPushSeq = -1;
