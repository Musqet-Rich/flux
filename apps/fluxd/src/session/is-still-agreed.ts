import { isDeepStrictEqual } from 'node:util';

import type { AgreedSignIn } from '../agent/agent.ts';
import type { LogStore } from '../log/log-store.ts';
import type { BoxAccounts } from './box-accounts.ts';
import type { Payer } from './judge-sign-in.ts';
import { signInAnswers } from './sign-in-answers.ts';

// Whether an agent may go on with what it was started with, and with who paid for its last turn.
// It opens turns by itself, so this holds also while no message waits (5-accounts, 3.4 and 3.6).
// What it would find by now is not looked at, only what the person said since.
export const isStillAgreed = (
  { log, box, accounts }: { log: LogStore; box: string; accounts: BoxAccounts },
  agreed: AgreedSignIn,
  { account, found }: Payer,
): boolean => {
  const all = [...(agreed.pays ? [agreed.pays] : []), ...agreed.beside];
  if (!isDeepStrictEqual(signInAnswers(log, box, all).agreed, agreed)) return false;
  // Then the answers were all there is to it.
  if (account === undefined || found) return true;
  const picked = accounts.current();
  const isSubscription = (): boolean =>
    log.values('account').some(({ body }) => body.id === account && body.type === 'subscription');
  return picked === account || (picked === null && isSubscription());
};
