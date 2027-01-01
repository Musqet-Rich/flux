import type { BoxAccount, BoxAccounts } from './box-accounts.ts';

// The accounts that a new turn on a box would use one of. With nothing picked that is the
// subscription it used last, or else any that is signed in, and never an API account (5-accounts, 2).
// None: it cannot be told.
export const usedAccounts = ({ picked, using, all }: BoxAccounts): readonly BoxAccount[] => {
  if (picked !== undefined) return [picked];
  if (using?.type === 'subscription') return [using];
  return all.filter(({ type, state }) => type === 'subscription' && state?.signedIn === true);
};
