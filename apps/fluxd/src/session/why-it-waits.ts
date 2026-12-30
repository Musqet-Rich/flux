import type { SessionState } from '@flux/protocol';
import { isDeepStrictEqual } from 'node:util';

import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from './session-log.ts';
import { turnEntries } from './turn-entries.ts';

// Why no turn may start, unless that is known already. `trouble`: more about it, for the person.
export const whyItWaits = (
  log: SessionLog,
  change: Partial<SessionState>,
  trouble?: string,
): Draft[] => {
  const before = Object.entries(log.state() ?? {});
  const known = Object.fromEntries(before.filter(([name]) => name in change));
  if (isDeepStrictEqual(known, change)) return [];
  return [...(trouble === undefined ? [] : [turnEntries.note(log, trouble)]), log.change(change)];
};
