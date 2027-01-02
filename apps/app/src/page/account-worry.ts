import type { Value } from '../connection/value-list.ts';
import { boxAccounts } from '../new/box-accounts.ts';
import { whyOut } from '../new/why-out.ts';

export interface AccountWorry {
  // For a row of the list, which has the box not in it.
  short: string;
  // For the page of its box.
  full: string;
}

// What keeps the account that is to pay on a box from being used now, if anything does.
export const accountWorry = (
  values: readonly Value[],
  box: string,
  now: number,
): AccountWorry | undefined => {
  const { picked, using } = boxAccounts(values, box);
  const state = (picked ?? using)?.state;
  if (state?.signedIn === false) {
    return {
      short: 'Its box is signed out of Claude Code',
      full: 'Claude Code is signed out here. Sign in on that computer itself.',
    };
  }
  const out = whyOut(state, now);
  if (out === undefined) return undefined;
  const { isRefused, isBack, when } = out;
  const [short, full] = isRefused
    ? ['Payment refused', 'The payment for its account was refused.']
    : ['Account used up', 'Its account is used up.'];
  return isBack
    ? { short: `${short}, back ${when}`, full: `${full} It can be used again ${when}.` }
    : { short: `${short}, tried again ${when}`, full: `${full} It can be tried again ${when}.` };
};
