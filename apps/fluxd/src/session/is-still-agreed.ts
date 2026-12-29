import { isDeepStrictEqual } from 'node:util';

import type { AgreedSignIn } from '../agent/agent.ts';
import type { LogStore } from '../log/log-store.ts';
import type { BoxAccounts } from './box-accounts.ts';
import type { Payer } from './judge-sign-in.ts';
import { keptAccount } from './kept-account.ts';
import { signInAnswers } from './sign-in-answers.ts';

// Whether an agent may go on with what it was started with, and with who paid for its last turn.
// It opens turns by itself, so this holds also while no message waits (5-accounts, 3.4 and 3.6).
// What it would find by now is not looked at, only what the person said since.
export const isStillAgreed = (
  { log, box, accounts }: { log: LogStore; box: string; accounts: BoxAccounts },
  agreed: AgreedSignIn,
  payer: Payer,
  hasWork: boolean,
): boolean => {
  const all = [...(agreed.pays ? [agreed.pays] : []), ...agreed.beside];
  if (!isDeepStrictEqual(signInAnswers(log, box, all).agreed, agreed)) return false;
  const { account, found } = payer;
  // Then the answers were all there is to it.
  if (account === undefined || found) return true;
  const picked = accounts.current();
  if (picked === account) return true;
  if (picked === null) return keptAccount.isSubscription(log, account);
  return keptAccount.of({ log, accounts }, payer, hasWork) !== undefined;
};
