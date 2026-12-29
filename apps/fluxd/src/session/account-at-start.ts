import type { Draft } from '../log/log-store.ts';
import { boxAccounts } from './box-accounts.ts';
import { judgeSignIn } from './judge-sign-in.ts';
import { lookAtSignIn } from './look-at-sign-in.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';

export type AccountParts = Pick<SessionParts, 'log' | 'box' | 'now' | 'signIn' | 'reposFolder'>;

// What a turn would write of the account that is signed in, so that the app can say who will pay
// before the box had its first session (5-accounts, 2). Nothing if that is known already. It starts
// no turn, and leaves what it cannot tell to the look before one.
export const accountAtStart = async (
  here: AgentHere,
  parts: AccountParts,
): Promise<readonly Draft[]> => {
  const { log, box, now, reposFolder } = parts;
  const { found } = await lookAtSignIn(here, reposFolder, parts);
  if (found?.account === undefined) return [];
  const verdict = judgeSignIn({ log, box, accounts: boxAccounts(log, box, now) }, found);
  // A key that was agreed to pays in place of the account. That one is used only by a turn.
  return verdict.go && verdict.payer.found !== undefined ? [] : verdict.entries;
};
