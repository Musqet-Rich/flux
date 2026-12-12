import type { FluxSettings } from '@flux/protocol';

import type { PushMessage } from '../create-notifier.ts';
import type { InboxEntry } from './inbox-entry.ts';

// An entry the phone gets instead of a manager (ADR 0042 §§ 10, 15), under the operator's notify
// toggles. An escalation is "needs you" (ADR 0060 § 1), so an ask, a report and a `crashed` (§ 10:
// a flat crash pushes nothing, so its escalation is new) go under `notifyOnAsk`; a late `idle`
// (§ 22) is progress, under `notifyOnIdle`; a `context-high` entry as `context-red` unless all three
// toggles are off (§ 20). True when it was pushed: the toggle allows it and `push` had somewhere
// to send it.
export const phoneEntry =
  (settings: { get: () => FluxSettings }, push: (message: PushMessage) => boolean) =>
  (entry: InboxEntry): boolean => {
    const flux = settings.get();
    const any = flux.notifyOnAsk || flux.notifyOnIdle || flux.notifyOnDone;
    const [type, on] =
      entry.kind === 'context-high'
        ? ['context-red', any]
        : entry.kind === 'idle'
          ? ['idle', flux.notifyOnIdle]
          : [entry.kind === 'ask' ? 'ask' : 'notify', flux.notifyOnAsk];
    const summary =
      entry.kind === 'idle' && entry.text === '' ? 'idle, nothing queued' : entry.text;
    return on && push({ session: entry.child, type, summary });
  };
