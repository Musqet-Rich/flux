import type { PushMessage, PushTiming } from './create-notifier.ts';
import { boxPushSeq } from './box-push-seq.ts';

// The box's own pushes, those of no one event (`notifier.push`: the router's escalations, the
// operator holds' reminder, storms, a restart's), go through the push schedule like the rest
// (ADR 0060, Consequences), so only the schedule sends: a late idle as progress, anything else as
// "needs you". They have no agent to choose, so they still push themselves (ADR 0061 § 2.2). Each
// is keyed by its session and `boxPushSeq`, a key no event has; a session holds one push at most
// (create-push-schedule.ts), so a held box push and a held event push replace each other, and the
// session's cancel paths drop it. A box push is never reminded. So during quiet hours a later
// notice (a storm, say) can replace an agent's held push: the feed's `push: true` then names a
// text that never went, the phone getting the notice instead. Outside them a live agent push (or
// an urgent one at any time) drops only the agent's held push, never a held box notice.
//
// A push about several sessions (a storm) is keyed by its first session only, so only that
// session's answer, write or view cancels it. Accepted: all that is lost is a held push dropped
// late, or kept, while the operator views another of those sessions.
export const boxPush =
  (offer: PushTiming['offer']) =>
  (message: PushMessage): Promise<void> =>
    offer({
      session: message.session,
      seq: boxPushSeq,
      cls: message.type === 'idle' ? 'progress' : 'needs',
      message,
    });
