import type { PushMessage, PushTiming } from './create-notifier.ts';

// The box's own pushes, those of no one event (`notifier.push`: the router's escalations, the
// operator holds' reminder, storms, a restart's), go through the push schedule like the rest
// (ADR 0060, Consequences), so only the schedule sends: a late idle as progress, anything else as
// "needs you". Each is keyed by its session's latest event, the row the push is about (an
// `escalated` row, say), so the cancel paths reach it; a second for the same session before any
// new event replaces the first.
export const boxPush =
  (lastSeq: (session: string) => number, offer: PushTiming['offer']) =>
  (message: PushMessage): Promise<void> =>
    offer({
      session: message.session,
      seq: lastSeq(message.session),
      cls: message.type === 'idle' ? 'progress' : 'needs',
      message,
    });
