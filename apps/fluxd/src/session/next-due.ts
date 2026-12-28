import { lacksFeature } from './lacks-feature.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import type { GivenMessage } from './turn-entries.ts';

// The message to begin a turn for now. Nothing if none waits, or if the log does not let one start.
export const nextDue = (parts: SessionParts, log: SessionLog): GivenMessage | undefined => {
  if (!log.isOurs()) return undefined;
  log.renewTerm();
  if (log.isDeleted() || lacksFeature(parts)) return undefined;
  const state = log.state();
  // Anything else in `doing` was left by a fluxd that is gone, and has to be put right first.
  if (state?.doing !== 'none' || state.run === 'waiting_for_account') return undefined;
  const [item] = log.waiting();
  return item?.message ? { item, message: item.message, sent: false, saidRead: false } : undefined;
};
