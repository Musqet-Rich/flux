import type { Account, AccountState, SignInAnswer } from '@flux/protocol';
import { settings } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';

export interface BoxAccount extends Pick<Account, 'id' | 'name'> {
  // Missing if the box has not said it.
  type: Account['type'] | undefined;
  state: AccountState | undefined;
}

export interface BoxAccounts {
  // The one the operator picked for this box.
  picked: BoxAccount | undefined;
  // The one it used last.
  using: BoxAccount | undefined;
  // All that this box has said something of.
  all: readonly BoxAccount[];
  // What the operator allowed there in place of the account, or beside it.
  allowed: readonly SignInAnswer[];
}

// What a box has said of the accounts it can use, and what the operator chose for it (5-accounts, 2).
export const boxAccounts = (values: readonly Value[], box: string): BoxAccounts => {
  const states = values.flatMap((one) =>
    one.kind === 'account.state' && one.box === box ? [one] : [],
  );
  const chosen = values.flatMap((one) => {
    if (one.kind !== 'setting') return [];
    const name = settings.readName(one.body.name);
    return name?.box === box ? [{ sort: name.sort, value: one.body.value, stamp: one.stamp }] : [];
  });
  const current = chosen.find(({ sort }) => sort === 'current');
  const picked = settings.resolve('current', current?.value, 'full');
  // Picking an account again is a wish to try it now, so the box does not count what it wrote
  // before that.
  const stateOf = (id: string): AccountState | undefined => {
    const last = states.find(({ body }) => body.account === id);
    const isPickedSince = id === picked && (current?.stamp ?? 0) >= (last?.stamp ?? 0);
    return last && isPickedSince ? { ...last.body, outUntil: null } : last?.body;
  };
  const find = (id: string): BoxAccount => {
    const account = values.flatMap((one) =>
      one.kind === 'account' && one.body.id === id ? [one.body] : [],
    )[0];
    return { id, name: account?.name ?? id, type: account?.type, state: stateOf(id) };
  };
  const using = values.flatMap((one) =>
    one.kind === 'account.using' && one.box === box ? [one.body.account] : [],
  )[0];
  return {
    picked: picked === null ? undefined : find(picked),
    using: using === undefined || using === null ? undefined : find(using),
    // What a key came to is written down as if it was an account, by the id of its box. No box can be
    // signed in to that.
    all: states
      .filter(({ body }) => !body.account.startsWith(`${box}.`))
      .map(({ body }) => find(body.account)),
    allowed: chosen
      .filter(({ sort }) => sort === 'sign-in')
      .map(({ value }) => settings.resolve('sign-in', value, 'full'))
      .filter((answer) => answer !== null)
      .filter(({ answer }) => answer === 'use'),
  };
};
