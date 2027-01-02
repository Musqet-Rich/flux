import type { Guard } from './guards.ts';
import { guards } from './guards.ts';

// The feature of a box that has it.
const name = 'look-account';

export interface AccountRequests {
  // Somebody wants to know who is signed in on this box now, as when a new session is about to begin.
  // The box looks at once, or as soon as it may look again, and answers once it has, which can take a
  // minute. What is news comes as `account.state` by the topic `entries`, before the answer. A box of an
  // earlier 3.0 says `unsupported`.
  'account.look': { params: Record<string, unknown>; result: AccountLooked };
}

export interface AccountLooked {
  // When that look began, by the clock of the box. `null`: it did not tell who is signed in. Left out if
  // the box did not look, as when it is about to end.
  at?: number | null | undefined;
}

type Half<H extends 'params' | 'result'> = {
  [M in keyof AccountRequests]: Guard<AccountRequests[M][H]>;
};

const params: Half<'params'> = { 'account.look': guards.isRecord };
const results: Half<'result'> = {
  'account.look': guards.isShape<AccountLooked>({ at: guards.isMaybe(guards.isNumber) }),
};

export const accountAsks: { name: typeof name; params: typeof params; results: typeof results } = {
  name,
  params,
  results,
};
