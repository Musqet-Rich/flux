import type { BoxAccounts } from './box-accounts.ts';
import { usedAccounts } from './used-accounts.ts';

// The one place that says whether who pays is as usual, and so needs no word before each start: a
// subscription that is signed in and has something left, and nothing that was allowed beside it or in
// its place. Whatever is not known to be so is not, with one exception: a subscription that goes on with
// paid extra usage once it is used up. Its box does not say so, and it counts as any other (5-accounts, 4).
export const isUsualPayer = (accounts: BoxAccounts, now: number): boolean => {
  const used = usedAccounts(accounts);
  return (
    accounts.allowed.length === 0 &&
    used.length > 0 &&
    used.every(
      ({ type, state }) =>
        type === 'subscription' &&
        state?.signedIn === true &&
        (state.signInEnds ?? Infinity) > now &&
        (state.outUntil ?? 0) <= now,
    )
  );
};
