import type { Entry } from '@flux/protocol';

import { isKnown } from './is-known.ts';

// The ids of messages that an agent had when it went, and may not have read or acted on
// (4-session-life, 3.7).
export const unsureMessages = (entries: readonly Entry[]): ReadonlySet<string> =>
  new Set(
    entries.flatMap((one) =>
      isKnown(one) && one.kind === 'turn.ended' ? (one.body.unsure ?? []) : [],
    ),
  );
