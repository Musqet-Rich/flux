import type { Home } from '../line/home.ts';
import type { KeepError } from '../line/keep-error.ts';

// Why nobody was let in, as far as this side can know: the box only closes the line, and does not
// say why (3-security, 2.3).
// - `bad_link`: not a whole link. `used_link`: it was tried on this page before.
// - `no_relay`, `no_box`: nobody to ask. `no_answer`: the box is there, and says nothing to this link.
// - `not_let_in`: ended while the digits were on screen.
// - `fault`: something broke in this page.
export type PairingEnd =
  | 'bad_link'
  | 'used_link'
  | 'no_relay'
  | 'no_box'
  | 'no_answer'
  | 'other_version'
  | 'not_let_in'
  | 'fault';

export type PairingState =
  // This browser is a member already, or has become one meanwhile, so nothing happens before the
  // person says so.
  | { is: 'asking' }
  | { is: 'connecting' }
  | { is: 'digits'; digits: string }
  | { is: 'ended'; why: PairingEnd }
  // The browser cannot be a member.
  | { is: 'cannot'; error: KeepError }
  | { is: 'joined'; home: Home };
