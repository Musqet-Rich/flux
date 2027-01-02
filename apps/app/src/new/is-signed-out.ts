import type { SignInAnswer } from '@flux/protocol';

import type { BoxAccounts } from './box-accounts.ts';
import { payerOf } from './payer-of.ts';
import { usedAccounts } from './used-accounts.ts';

const paysItself = (answer: SignInAnswer): boolean => payerOf(answer) !== 'account';

// Whether nothing that a new turn on a box would use is signed in there, as far as the box has said.
export const isSignedOut = (accounts: BoxAccounts): boolean => {
  const used = usedAccounts(accounts);
  // Something that was allowed pays there, and nobody ever signed in.
  if (accounts.all.length === 0 && accounts.allowed.some(paysItself)) return false;
  return used.length > 0
    ? used.every(({ state }) => state?.signedIn === false)
    : accounts.all.every(({ state }) => state?.signedIn !== true);
};
