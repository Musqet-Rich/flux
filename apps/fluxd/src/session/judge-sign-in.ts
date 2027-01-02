import type { FoundSignIn, SessionState } from '@flux/protocol';
import { isDeepStrictEqual } from 'node:util';

import type { AgreedSignIn, SignInFound } from '../agent/agent.ts';
import type { Draft, LogStore } from '../log/log-store.ts';
import { accountId } from './account-id.ts';
import type { BoxAccounts } from './box-accounts.ts';
import { type Agreement, signInAnswers } from './sign-in-answers.ts';

// Who pays for a turn.
export interface Payer {
  // Nothing if an organisation's own program or server decides, as nobody can know it.
  readonly account?: string;
  // What was found and pays in place of the account.
  readonly found?: FoundSignIn;
}

type Waits = Required<Pick<SessionState, 'run' | 'why' | 'foundSignIns'>>;

// An agent that runs, and the account that it keeps for now, whatever is picked.
export interface Kept {
  readonly agreed: AgreedSignIn;
  readonly account: string;
}

export type SignInVerdict =
  // `entries` go into the log with the turn.
  | {
      readonly go: true;
      readonly agreed: AgreedSignIn;
      readonly payer: Payer;
      readonly entries: readonly Draft[];
    }
  | {
      readonly go: false;
      readonly state: Waits;
      readonly entries: readonly Draft[];
      // It outranks all that a process that runs already could hold against it.
      readonly isManaged: boolean;
    };

// So many are asked about at once. The rest is when it looks again.
const mostAsked = 20;

const wait = (
  run: 'needs_you' | 'waiting_for_account',
  why: string,
  entries: readonly Draft[] = [],
): SignInVerdict => ({
  go: false,
  state: { run, why, foundSignIns: null },
  entries,
  isManaged: false,
});

const byAccount = (
  accounts: BoxAccounts,
  { account, isUnsure, pays }: SignInFound,
  agreed: AgreedSignIn,
  kept: Kept | undefined,
): SignInVerdict => {
  const [using, picked] = [accounts.using(), accounts.current()];
  if (account === undefined) {
    // Managed settings hide the account, and the person said yes to them.
    if (agreed.beside.some(({ from }) => from === 'managed')) {
      return { go: true, agreed, payer: {}, entries: [] };
    }
    // Never written down as signed out. If it was known before, there is no doubt about it.
    if (isUnsure === true) {
      return accounts.isSignedOut()
        ? wait('waiting_for_account', 'no_account')
        : wait('needs_you', 'no_answer');
    }
    // Somebody may be signed in all the same, in a way that Flux does not know.
    const entries = pays === 'unknown' ? [] : accounts.signedOutAll();
    return wait('waiting_for_account', 'no_account', entries);
  }
  const id = accountId(account);
  // Only that agent has it. One that has to be started anew signs in with what is found. If that is
  // neither the one it keeps nor the picked one, it may have taken up what nobody agreed to.
  const isKnown = id !== undefined && (id === kept?.account || id === picked);
  if (kept && isKnown && isDeepStrictEqual(kept.agreed, agreed)) {
    return { go: true, agreed, payer: { account: kept.account }, entries: [] };
  }
  const expected = picked ?? using;
  if (id === undefined) return wait('needs_you', 'other_account');
  // Written down, so that the app can offer it.
  if (expected !== null && expected !== id) {
    return wait('needs_you', 'other_account', accounts.seen(id, account, false));
  }
  // One that costs money for each turn is only used if the person picked it.
  if (account.pays === 'api' && picked !== id) {
    return wait('waiting_for_account', 'no_account', accounts.seen(id, account, false));
  }
  if (accounts.isOut(id)) {
    return wait('waiting_for_account', 'no_account', accounts.seen(id, account, false));
  }
  return {
    go: true,
    agreed,
    payer: { account: id },
    entries: accounts.seen(id, account, true),
  };
};

const ask = ({ ask: all }: Agreement): SignInVerdict => ({
  go: false,
  state: { run: 'needs_you', why: 'sign_in', foundSignIns: all.slice(0, mostAsked) },
  entries: [],
  isManaged: all.some(({ from }) => from === 'managed'),
});

// Whether a turn may start with what the agent would sign in with now, and who pays for it
// (5-accounts, 3.6). `found`: nothing if the agent did not say, and `unusable` if it does not do what
// Flux needs.
export const judgeSignIn = (
  { log, box, accounts }: { log: LogStore; box: string; accounts: BoxAccounts },
  found: SignInFound | 'unusable' | undefined,
  kept?: Kept,
): SignInVerdict => {
  if (found === 'unusable') return wait('needs_you', 'unusable_agent');
  if (found === undefined) return wait('needs_you', 'no_answer');
  if (found.isItsOwn === true) return { go: true, agreed: { beside: [] }, payer: {}, entries: [] };
  const agreement = signInAnswers(log, box, found.others);
  if (agreement.ask.length > 0) return ask(agreement);
  const { agreed, payer } = agreement;
  if (payer === undefined) return byAccount(accounts, found, agreed, kept);
  const account = `${box}.${payer.id}`;
  return {
    go: true,
    agreed,
    payer: { account, found: payer },
    entries: accounts.usedAgain(account),
  };
};
