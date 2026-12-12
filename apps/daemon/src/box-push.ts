import type { PushMessage, PushTiming } from './create-notifier.ts';
import { boxPushSeq } from './box-push-seq.ts';

// The box's own pushes, those of no one event (`notifier.push`: the router's escalations, the
// operator holds' reminder, storms, a restart's), go through the push schedule like the rest
// (ADR 0060, Consequences), so only the schedule sends: a late idle as progress, anything else as
// "needs you". Each is keyed by its session and `boxPushSeq`, a key no event has, so a second box
// push for the session replaces only the first, never an event's held push; the session's cancel
// paths drop it with the rest. A box push gets no reminder (create-push-schedule.ts).
//
// A push about several sessions (a storm) is keyed by its first session only, so only that
// session's answer, write or view cancels it. Accepted: with no reminder, all that is lost is a
// held push dropped late while the operator, already active, views another of those sessions.
export const boxPush =
  (offer: PushTiming['offer']) =>
  (message: PushMessage): Promise<void> =>
    offer({
      session: message.session,
      seq: boxPushSeq,
      cls: message.type === 'idle' ? 'progress' : 'needs',
      message,
    });
