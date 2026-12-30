import { boxAccounts } from '../new/box-accounts.ts';
import type { PaysLine } from '../new/who-pays-text.ts';
import { whoPaysText } from '../new/who-pays-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

// Which sign-in the sessions of a box use, and who pays. Missing if nothing is known of it.
export const useSessionPayer = (
  { clock, connection }: Pick<AppParts, 'clock' | 'connection'>,
  box: string,
): readonly PaysLine[] | undefined => {
  const { state, values } = useWatched(connection.values);
  const now = useWatched(clock);
  if (state !== 'ready' && state !== 'catching_up') return undefined;
  const accounts = boxAccounts(values, box);
  const { picked, using, all, allowed } = accounts;
  const isKnown = (picked ?? using ?? all[0] ?? allowed[0]) !== undefined;
  return isKnown ? whoPaysText(accounts, now, { isSending: false }) : undefined;
};
