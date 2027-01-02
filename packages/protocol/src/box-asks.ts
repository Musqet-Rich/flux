import type { AccountRequests } from './account-asks.ts';
import { accountAsks } from './account-asks.ts';
import type { PairingRequests } from './pairing-asks.ts';
import { pairingAsks } from './pairing-asks.ts';
import type { PushRequests } from './push-asks.ts';
import { pushAsks } from './push-asks.ts';
import type { SignInRequests } from './sign-in-asks.ts';
import { signInAsks } from './sign-in-asks.ts';
import type { TerminalRequests } from './terminal-asks.ts';
import { terminalAsks } from './terminal-asks.ts';

// What an app asks of the box it is connected to that is neither in a log nor a value: to let somebody
// in, to be told while it is closed, to sign in to an account, to run a
// command, and to look who is signed in.
export interface BoxRequests
  extends AccountRequests, PairingRequests, PushRequests, SignInRequests, TerminalRequests {}

type Of<H extends 'params' | 'results'> = (typeof accountAsks)[H] &
  (typeof pairingAsks)[H] &
  (typeof pushAsks)[H] &
  (typeof signInAsks)[H] &
  (typeof terminalAsks)[H];

const params: Of<'params'> = {
  ...accountAsks.params,
  ...pairingAsks.params,
  ...pushAsks.params,
  ...signInAsks.params,
  ...terminalAsks.params,
};

const results: Of<'results'> = {
  ...accountAsks.results,
  ...pairingAsks.results,
  ...pushAsks.results,
  ...signInAsks.results,
  ...terminalAsks.results,
};

export const boxAsks: { params: typeof params; results: typeof results } = { params, results };
