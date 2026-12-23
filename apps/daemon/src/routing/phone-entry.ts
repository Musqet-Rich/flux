import type { FluxSettings } from '@flux/protocol';

import type { PushMessage } from '../create-notifier.ts';
import { entryText } from './entry-text.ts';
import type { InboxEntry } from './inbox-entry.ts';

// An entry the phone gets instead of a manager (ADR 0042 §§ 10, 15), under the operator's notify
// toggles. An escalation is "needs you" (ADR 0060 § 1), so a report and a `crashed` (§ 10:
// a flat crash pushes nothing, so its escalation is new) go under `notifyOnAsk`; a late `idle`
// (§ 22) is progress, under `notifyOnIdle`; a `context-high` entry is context housekeeping, never
// pushed (ADR 0060 § 1). True when it was pushed: the toggle allows it and `push` had somewhere to
// send it.
export const phoneEntry =
  (settings: { get: () => FluxSettings }, push: (message: PushMessage) => boolean) =>
  (entry: InboxEntry): boolean => {
    if (entry.kind === 'context-high') return false;
    const flux = settings.get();
    const [type, on] =
      entry.kind === 'idle' ? ['idle', flux.notifyOnIdle] : ['notify', flux.notifyOnAsk];
    const summary =
      entry.kind === 'idle' && entry.text === '' ? 'idle, nothing queued' : entry.text;
    // Capped: an entry of several needs is longer, and a push past its size limit is never sent.
    const words = entryText.cut(summary, entryText.cap);
    return on && push({ session: entry.child, type, summary: words });
  };
