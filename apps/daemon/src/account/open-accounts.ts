import type { DatabaseSync } from 'node:sqlite';

import type { SpendStore } from '../spend/create-spend-store.ts';
import { createSpendStore } from '../spend/create-spend-store.ts';
import type { AccountUsage } from './create-account-usage.ts';
import { createAccountUsage } from './create-account-usage.ts';

// The two stores over the accounts' usage readings, opened together: the one that files them with
// each session (create-account-usage.ts), and the Spend page's, which reads them back with each
// account's stop line and the sessions' tokens (spend/create-spend-store.ts).

export interface Accounts {
  accountUsage: AccountUsage;
  spend: SpendStore;
}

export const openAccounts = (db: DatabaseSync): Accounts => ({
  accountUsage: createAccountUsage(db),
  spend: createSpendStore(db),
});
