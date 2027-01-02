import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { Account } from './network-bodies.ts';
import { networkBodies } from './network-bodies.ts';

// A sign-in that waits for its code.
export interface SignInWaits {
  id: string;
  // Anthropic's own page, where the person signs in and gets the code. See `isLink`.
  link: string;
  // When the box gives it up, by the clock of the box.
  until: number;
}

// Signing in to an account with the agent's own command, on the box that the app is connected to
// (5-accounts, 3.1). Flux carries the link one way and the code the other. Neither is in a log, an error
// or a file, and no agent can ask any of this. A box has one at a time. `not_allowed`, to each of these:
// only an app that is paired may ask.
export interface SignInRequests {
  // Begins one, or gives that of this app that waits already, so to ask twice does no harm. `busy`:
  // another device has one. `no_agent`: there is no agent here that can do it. `bad_link`: the command
  // gave an address that is not Anthropic's, and was ended. `timed_out`: it gave none.
  'signin.begin': { params: Record<string, unknown>; result: SignInWaits };
  // The one of this app, so that it is found again after a break. `busy`: another device has one.
  'signin.now': { params: Record<string, unknown>; result: SignInWaits | { id?: undefined } };
  // Hands the code to the command, which can take a while. `bad_code`: it is not a whole code, and the
  // box still waits for it. All else ends the sign-in: `refused`, `timed_out`, and `not_saved` if
  // nobody is signed in after it, or it cannot be told who. What came of it is told again to this app
  // if it asks again. `not_found`: this app has no such sign-in.
  'signin.code': { params: { id: string; code: string }; result: { account: Account } };
  // Ends it. Also fine if it is over, and too late once the command has signed somebody in: then the account
  // stays. Which of the two it was says the answer to `signin.code`.
  'signin.cancel': { params: { id: string }; result: Record<string, unknown> };
}

type Half<H extends 'params' | 'result'> = {
  [M in keyof SignInRequests]: Guard<SignInRequests[M][H]>;
};

const { isShape, isEither, isRecord, isString, isMatch } = guards;

const longest = { link: 4096, code: 2048 };

// Both the box and the app look, and neither opens or shows anything else. By the text and not by its
// parts, as what reads an address may take odd signs in another way: so there is no user, no port and no
// other host in it.
const isLink = isMatch(
  /^(?=.{1,4096}$)https:\/\/claude\.(?:ai|com)\/(?:cai\/)?oauth\/authorize\?[!-~]+$/u,
);

// As Anthropic's page shows it: two parts with a `#` between them, on one line.
const isCode = isMatch(/^(?=.{3,2048}$)[!"$-~]+#[!"$-~]+$/u);

const isWaiting = isShape<SignInWaits>({ id: ids.isRandom, link: isLink, until: fields.isTime });
const isNothing = (value: unknown): value is undefined => value === undefined;

const params: Half<'params'> = {
  'signin.begin': isRecord,
  'signin.now': isRecord,
  // Any text, as a box answers `bad_code` to one that is none.
  'signin.code': isShape<SignInRequests['signin.code']['params']>({
    id: ids.isRandom,
    code: isString,
  }),
  'signin.cancel': isShape<SignInRequests['signin.cancel']['params']>({ id: ids.isRandom }),
};

const results: Half<'result'> = {
  'signin.begin': isWaiting,
  'signin.now': isEither(isWaiting, isShape<{ id?: undefined }>({ id: isNothing })),
  'signin.code': isShape<SignInRequests['signin.code']['result']>({
    account: networkBodies.account,
  }),
  'signin.cancel': isRecord,
};

export const signInAsks: {
  // The name of the feature of a box that can do this (2-messages-versions, 2.6).
  name: string;
  // In UTF-16 units.
  longest: typeof longest;
  isLink: Guard<string>;
  isCode: Guard<string>;
  params: typeof params;
  results: typeof results;
} = { name: 'sign-in', longest, isLink, isCode, params, results };
