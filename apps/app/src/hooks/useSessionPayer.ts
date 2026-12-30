import type { SessionRow } from '@flux/protocol';

import { boxAccounts } from '../new/box-accounts.ts';
import { whoPaysNew } from '../new/who-pays-new.ts';
import type { PaysLine } from '../new/who-pays-text.ts';
import { whoPaysText } from '../new/who-pays-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

export interface SessionPayer {
  title: string;
  lines: readonly PaysLine[];
}

// Which sign-in a session uses, and who pays. Missing if nothing is known of it.
export const useSessionPayer = (
  { clock, connection }: Pick<AppParts, 'clock' | 'connection'>,
  { agent, owner: box }: Pick<SessionRow, 'agent' | 'owner'>,
): SessionPayer | undefined => {
  const { state, values } = useWatched(connection.values);
  const now = useWatched(clock);
  if (state !== 'ready' && state !== 'catching_up') return undefined;
  const accounts = boxAccounts(values, box);
  if (agent !== 'claude') return { title: 'Who pays', lines: whoPaysNew(agent, accounts, now) };
  const { picked, using, all, allowed } = accounts;
  const isKnown = (picked ?? using ?? all[0] ?? allowed[0]) !== undefined;
  return isKnown
    ? { title: 'Account', lines: whoPaysText(accounts, now, { isSending: false }) }
    : undefined;
};
