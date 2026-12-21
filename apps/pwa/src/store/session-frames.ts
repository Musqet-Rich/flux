import type { Ephemeral } from '@flux/protocol';

import { accountUsage } from './account-usage.ts';
import type { StoreInternals } from './store-state.ts';

// The session frames that restate a whole and need no open log, for box-link.ts: an account's
// usage on the session list (account-usage.ts, whose `rate_limit` fold rides here too), and a
// session's live processes (ADR 0063 § 14), which replace the list the Processes tab shows
// (process-actions.ts). A module of its own since box-link is at its ten modules.

type Frame = Extract<Ephemeral, { type: 'session.account' | 'process' }>;

const on = (i: StoreInternals, data: Frame): void => {
  if (data.type === 'process') i.state.processes[data.session] = data.processes;
  else accountUsage.frame(i.state.sessions, data);
};

export const sessionFrames: { on: typeof on; rateLimit: typeof accountUsage.fold } = {
  on,
  rateLimit: accountUsage.fold,
};
