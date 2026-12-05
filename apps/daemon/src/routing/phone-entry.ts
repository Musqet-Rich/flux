import type { FluxSettings } from '@flux/protocol';

import type { PushMessage } from '../create-notifier.ts';
import type { InboxEntry } from './inbox-entry.ts';

// An entry the phone gets instead of a manager (ADR 0042 §§ 10, 15), under the operator's notify
// toggles: an ask under `notifyOnAsk`; a `context-high` entry as `context-red` unless all three
// toggles are off (§ 20); a late `idle` (§ 22), and a `crashed` (§ 10: a flat crash pushes
// nothing, so its escalation is new), under `notifyOnIdle`; anything else under `notifyOnDone`. True when it was pushed: the toggle
// allows it and `push` had somewhere to send it.
export const phoneEntry =
  (settings: { get: () => FluxSettings }, push: (message: PushMessage) => boolean) =>
  (entry: InboxEntry): boolean => {
    const flux = settings.get();
    const any = flux.notifyOnAsk || flux.notifyOnIdle || flux.notifyOnDone;
    const [type, on] =
      entry.kind === 'ask'
        ? ['ask', flux.notifyOnAsk]
        : entry.kind === 'context-high'
          ? ['context-red', any]
          : entry.kind === 'idle'
            ? ['idle', flux.notifyOnIdle]
            : entry.kind === 'crashed'
              ? ['notify', flux.notifyOnIdle]
              : ['notify', flux.notifyOnDone];
    const summary =
      entry.kind === 'idle' && entry.text === '' ? 'idle, nothing queued' : entry.text;
    return on && push({ session: entry.child, type, summary });
  };
