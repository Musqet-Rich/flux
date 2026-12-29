import type { LogStore } from '../log/log-store.ts';
import type { BoxAccounts } from './box-accounts.ts';
import type { Payer } from './judge-sign-in.ts';

const isSubscription = (log: LogStore, account: string): boolean =>
  log.values('account').some(({ body }) => body.id === account && body.type === 'subscription');

// The account that an agent keeps though another is picked by now, as what it left running would
// end with it. Never one that costs money for each turn, or that was refused (5-accounts, 3.2).
const of = (
  { log, accounts }: { log: LogStore; accounts: BoxAccounts },
  { account }: Payer,
  hasWork: boolean,
): string | undefined => {
  if (!hasWork || account === undefined) return undefined;
  const picked = accounts.current();
  if (picked === null || picked === account || accounts.wasRefused(account)) return undefined;
  return isSubscription(log, account) ? account : undefined;
};

export const keptAccount = { of, isSubscription };
