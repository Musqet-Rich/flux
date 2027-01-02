import type { AccountOut, AccountState } from '@flux/protocol';
import { ids, settings } from '@flux/protocol';

import type { SignInFound } from '../agent/agent.ts';
import type { Draft, LogStore } from '../log/log-store.ts';

type SignedIn = NonNullable<SignInFound['account']>;

const day = 24 * 60 * 60_000;
// A sign-in can end this much before the time the agent tells (5-accounts, 3.1).
const early = 3 * day;

interface KnownAccounts {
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
  // Whether another one is signed in here.
  readonly isOtherThere: (account: string) => boolean;
  // Whether the box has said something of it.
  readonly isHeardOf: (account: string) => boolean;
  // Whether the one that is to pay is known to be signed out.
  readonly isSignedOut: () => boolean;
}

export interface BoxAccounts extends KnownAccounts {
  // What the box has to write of an account that is signed in here, as far as it is news. There is
  // room for one, so any other is not signed in any more. `isUsed`: a turn is about to run on it.
  readonly seen: (id: string, account: SignedIn, isUsed: boolean) => Draft[];
  // That it is the one in use, if that is news.
  readonly inUse: (id: string) => Draft[];
  // It was refused.
  readonly signedOut: (account: string) => Draft[];
  // Nobody is signed in here.
  readonly signedOutAll: () => Draft[];
  // What is known of this one, if it was not refused. It may only not be there any more.
  readonly usable: (account: string) => AccountState | undefined;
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

// As `outUntil` of one that only is not there any more. It was not refused, so an agent that runs on
// it can go on. A time long past, as a field that is left out keeps what it was.
const notThere = 0;

// What takes that back.
const notGone = (known: AccountState | undefined): Partial<AccountState> =>
  known?.outUntil === notThere ? { outUntil: null } : {};

// Whether it was refused as signed out, and nothing shows that somebody has signed in to it since. An
// agent can go on saying that it is signed in to one that is refused. So only another end of the sign-in
// shows that, or that it was not there for a while. Without an end only a turn can tell.
const isStillRefused = (known: AccountState | undefined, signInEnds: number | null): boolean =>
  known?.signedIn === false &&
  (known.outUntil ?? null) === null &&
  (known.signInEnds ?? null) === signInEnds;

const isRefused = (known: AccountState | undefined): boolean =>
  known !== undefined &&
  known.outUntil !== notThere &&
  (typeof known.outUntil === 'number' || !known.signedIn);

const picked = (log: LogStore, box: string): { value: string | null; stamp: number } => {
  const name = settings.writeName({ sort: 'current', box });
  const entry = log.values('setting').find(({ body }) => body.name === name);
  const value = settings.resolve('current', entry?.body.value, 'full');
  return { value, stamp: entry?.stamp ?? 0 };
};

// What stands for a key was never signed in to.
const accountsOf = (log: LogStore, box: string): AccountState[] =>
  log
    .values('account.state')
    .filter(({ log: of, body }) => ids.boxOf(of) === box && !body.account.startsWith(`${box}.`))
    .map(({ body }) => body);

const knownAccounts = (log: LogStore, box: string, now: () => number): KnownAccounts => {
  const known = (account: string): Known | undefined => stateOf(log, box, account);
  const using = (): string | null =>
    log.values('account.using').find((one) => ids.boxOf(one.log) === box)?.body.account ?? null;
  const paying = (): AccountState | undefined => {
    const account = picked(log, box).value ?? using();
    return account === null ? undefined : known(account)?.body;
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
    isOtherThere: (account) =>
      accountsOf(log, box).some((one) => one.signedIn && one.account !== account),
    isHeardOf: (account) => known(account) !== undefined,
    isSignedOut: () => paying()?.signedIn === false,
  };
};

// What this box knows of the accounts it can use (5-accounts, 2).
export const boxAccounts = (log: LogStore, box: string, now: () => number): BoxAccounts => {
  const all = knownAccounts(log, box, now);
  const known = (account: string): AccountState | undefined => stateOf(log, box, account)?.body;
  const state = (account: string, change: Partial<AccountState>): Draft => ({
    kind: 'account.state',
    body: { account, signedIn: true, ...change, readAt: now() },
  });
  const news = (id: string, signInEnds: number | null, isUsed: boolean): Draft[] => {
    const before = known(id);
    const isSame = before?.signedIn === true && (before.signInEnds ?? null) === signInEnds;
    if (isSame && !(isUsed && isRefused(before))) return [];
    if (!isUsed && isStillRefused(before, signInEnds)) return [];
    // That somebody signs in to it again does not make it usable sooner.
    const change = isUsed ? { outUntil: null, out: null } : notGone(before);
    return [state(id, { signInEnds, ...change })];
  };
  // All but this one. Also one that was refused: if somebody signs in to it again, that is news then.
  const gone = (but?: string): Draft[] =>
    accountsOf(log, box)
      .filter((one) => one.account !== but && (one.signedIn || (one.outUntil ?? null) === null))
      .map(({ account, outUntil }) =>
        state(account, { signedIn: false, outUntil: outUntil ?? notThere }),
      );
  const inUse = (id: string): Draft[] =>
    all.using() === id ? [] : [{ kind: 'account.using', body: { account: id } }];
  return {
    ...all,
    seen: (id, { pays, email, signedInUntil }, isUsed) => [
      ...gone(id),
      ...(log.values('account').some(({ body }) => body.id === id)
        ? []
        : [{ kind: 'account' as const, body: { id, name: email ?? id, type: pays } }]),
      ...news(id, signedInUntil === undefined ? null : signedInUntil - early, isUsed),
      ...(isUsed ? inUse(id) : []),
    ],
    inUse,
    signedOut: (account) => {
      const last = known(account);
      return last?.signedIn === false && isRefused(last)
        ? []
        : [state(account, { signedIn: false, ...notGone(last) })];
    },
    signedOutAll: () => gone(),
    usable: (account) => (isRefused(known(account)) ? undefined : known(account)),
    ranOut: (account, until, out) => state(account, { outUntil: until, out }),
    usedAgain: (account) =>
      isRefused(known(account)) ? [state(account, { outUntil: null, out: null })] : [],
  };
};
