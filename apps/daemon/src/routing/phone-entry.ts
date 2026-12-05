import type { FluxSettings } from '@flux/protocol';

import type { PushMessage } from '../create-notifier.ts';
import type { InboxEntry } from './inbox-entry.ts';

// An entry the phone gets instead of a manager (ADR 0042 §§ 10, 15), under the operator's notify
// toggles: an ask under `notifyOnAsk`; a `context-high` entry as `context-red` unless all three
// toggles are off (§ 20); anything else under `notifyOnDone`. True when it was pushed.
export const phoneEntry =
  (settings: { get: () => FluxSettings }, push: (message: PushMessage) => void) =>
  (entry: InboxEntry): boolean => {
    const flux = settings.get();
    const any = flux.notifyOnAsk || flux.notifyOnIdle || flux.notifyOnDone;
    const [type, on] =
      entry.kind === 'ask'
        ? ['ask', flux.notifyOnAsk]
        : entry.kind === 'context-high'
          ? ['context-red', any]
          : ['notify', flux.notifyOnDone];
    if (on) push({ session: entry.child, type, summary: entry.text });
    return on;
  };
