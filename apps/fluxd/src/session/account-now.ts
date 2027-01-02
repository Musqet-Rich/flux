import type { Draft } from '../log/log-store.ts';
import { accountId } from './account-id.ts';
import { type BoxAccounts, boxAccounts } from './box-accounts.ts';
import { judgeSignIn } from './judge-sign-in.ts';
import { lookAtSignIn } from './look-at-sign-in.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';

export type AccountParts = Pick<SessionParts, 'log' | 'box' | 'now' | 'signIn' | 'reposFolder'>;

export interface AccountNow {
  // What is news of it.
  readonly entries: readonly Draft[];
  // Whether the agent said who is signed in, or that nobody is.
  readonly isKnown: boolean;
}

// No turn runs on what a look has seen, so that takes back no refusal. Whom a turn would use is
// written all the same.
const asSeen = (accounts: BoxAccounts): BoxAccounts => ({
  ...accounts,
  seen: (id, account, isUsed) => [
    ...accounts.seen(id, account, false),
    ...(isUsed ? accounts.inUse(id) : []),
  ],
});

// Which account an agent is signed in with now, as far as a turn would write it, so that the app can
// say who will pay before the box had its first session, and after somebody signed in or out
// (5-accounts, 2). It starts no turn, and leaves what it cannot tell to the look before one.
export const accountNow = async (here: AgentHere, parts: AccountParts): Promise<AccountNow> => {
  const { log, box, now, reposFolder } = parts;
  const { found } = await lookAtSignIn(here, reposFolder, parts);
  if (found === undefined || found.isUnsure === true) return { entries: [], isKnown: false };
  const accounts = asSeen(boxAccounts(log, box, now));
  const { account } = found;
  // With a key or managed settings about, that no account is told need not mean that nobody is
  // signed in.
  if (account === undefined) {
    return { entries: found.pays === 'nobody' ? accounts.signedOutAll() : [], isKnown: true };
  }
  const verdict = judgeSignIn({ log, box, accounts }, found);
  const isOfKey = verdict.go ? verdict.payer.found !== undefined : verdict.state.why === 'sign_in';
  if (!isOfKey) return { entries: verdict.entries, isKnown: true };
  // A key pays in place of the account, or has to be asked about first. So that account is not in
  // use, and one that was never heard of is left to a turn.
  const id = accountId(account);
  const isHeardOf = id !== undefined && accounts.isHeardOf(id);
  return { entries: isHeardOf ? accounts.seen(id, account, false) : [], isKnown: true };
};
