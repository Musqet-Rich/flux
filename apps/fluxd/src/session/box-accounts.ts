import type { AccountOut, AccountState } from '@flux/protocol';
import { ids, settings } from '@flux/protocol';

import type { SignInFound } from '../agent/agent.ts';
import type { Draft, LogStore } from '../log/log-store.ts';

type SignedIn = NonNullable<SignInFound['account']>;

const day = 24 * 60 * 60_000;
// A sign-in can end this much before the time the agent tells (5-accounts, 3.1).
const early = 3 * day;

export interface BoxAccounts {
  // The one the operator picked for this box, if any.
  readonly current: () => string | null;
  // The one this box used last.
  readonly using: () => string | null;
  // Whether it was refused, and may not be tried yet.
  readonly isOut: (account: string) => boolean;
  // What is known of the one that is to pay.
  readonly paying: () => AccountState | undefined;
  // Until when that one is used up. Nothing if it is not known to be.
  readonly outUntil: () => number | undefined;
  // Whether it ran out or was signed out when it was used last.
  readonly wasRefused: (account: string) => boolean;
  // What the box has to write of an account that is signed in here, as far as it is news.
  readonly seen: (id: string, account: SignedIn, isUsed: boolean) => Draft[];
  readonly signedOut: (account: string) => Draft[];
  // `until`: when it can be tried again.
  readonly ranOut: (account: string, until: number, out: AccountOut) => Draft;
  // That an account which ran out or was refused is used again, as the person wants it.
  readonly usedAgain: (account: string) => Draft[];
}

interface Known {
  readonly body: AccountState;
  readonly stamp: number;
}

const stateOf = (log: LogStore, box: string, account: string): Known | undefined =>
  log
    .values('account.state')
    .find((one) => ids.boxOf(one.log) === box && one.body.account === account);

const isRefused = (known: AccountState | undefined): boolean =>
  known !== undefined && (!known.signedIn || typeof known.outUntil === 'number');

const picked = (log: LogStore, box: string): { value: string | null; stamp: number } => {
  const name = settings.writeName({ sort: 'current', box });
  const entry = log.values('setting').find(({ body }) => body.name === name);
  const value = settings.resolve('current', entry?.body.value, 'full');
  return { value, stamp: entry?.stamp ?? 0 };
};

// What this box knows of the accounts it can use (5-accounts, 2).
export const boxAccounts = (log: LogStore, box: string, now: () => number): BoxAccounts => {
  const known = (account: string): Known | undefined => stateOf(log, box, account);
  const state = (account: string, change: Partial<AccountState>): Draft => ({
    kind: 'account.state',
    body: { account, signedIn: true, ...change, readAt: now() },
  });
  const using = (): string | null =>
    log.values('account.using').find((one) => ids.boxOf(one.log) === box)?.body.account ?? null;
  const paying = (): AccountState | undefined => {
    const account = picked(log, box).value ?? using();
    return account === null ? undefined : known(account)?.body;
  };
  const news = (id: string, signInEnds: number | null, isUsed: boolean): Draft[] => {
    const before = known(id)?.body;
    const isSame = before?.signedIn === true && (before.signInEnds ?? null) === signInEnds;
    if (isSame && !(isUsed && isRefused(before))) return [];
    return [state(id, { signInEnds, ...(isUsed && { outUntil: null, out: null }) })];
  };
  return {
    current: () => picked(log, box).value,
    using,
    isOut: (account) => {
      const last = known(account);
      if (last === undefined || (last.body.outUntil ?? 0) <= now()) return false;
      // Picking it again is a wish to try it now.
      const { value, stamp } = picked(log, box);
      return value !== account || stamp < last.stamp;
    },
    paying,
    outUntil: () => paying()?.outUntil ?? undefined,
    wasRefused: (account) => isRefused(known(account)?.body),
    seen: (id, { pays, email, signedInUntil }, isUsed) => [
      ...(log.values('account').some(({ body }) => body.id === id)
        ? []
        : [{ kind: 'account' as const, body: { id, name: email ?? id, type: pays } }]),
      ...news(id, signedInUntil === undefined ? null : signedInUntil - early, isUsed),
      ...(isUsed && using() !== id
        ? [{ kind: 'account.using' as const, body: { account: id } }]
        : []),
    ],
    signedOut: (account) =>
      known(account)?.body.signedIn === false ? [] : [state(account, { signedIn: false })],
    ranOut: (account, until, out) => state(account, { outUntil: until, out }),
    usedAgain: (account) =>
      isRefused(known(account)?.body) ? [state(account, { outUntil: null, out: null })] : [],
  };
};
