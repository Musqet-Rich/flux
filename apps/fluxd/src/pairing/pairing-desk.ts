import type { Caller, MemberType } from '@flux/protocol';

import type { Line, Stranger } from './line.ts';
import type { PairingOptions } from './pairing.ts';
import { Pairing } from './pairing.ts';
import { PairingRefusedError } from './pairing-refused-error.ts';
import type { PairingScreen } from './pairing-screen.ts';

// Where strangers go who call this box (3-security, 3.1). It has no network: whoever holds the
// connections brings them here once `handshake.receive` has read the hello.

export interface PairingDesk {
  // What the new member is to be. One pairing at a time.
  open: (type: MemberType, screen: PairingScreen) => Pairing;
  // Only for a caller whose hello was read just now. Without an open pairing the line is closed and
  // nothing is said.
  take: (caller: Caller, line: Line) => Stranger;
  // Before the box closes, or an open pairing would keep its strangers and the program. It ends as
  // cancelled. One that is approved just now goes on to its end by itself.
  close: () => void;
}

const nobody: Stranger = { data: () => {}, gone: () => {} };

// `self` is this box.
export const pairingDesk = (self: string, options: PairingOptions): PairingDesk => {
  const { members } = options;
  let pairing: Pairing | undefined;
  let isClosed = false;
  return {
    open: (type, screen) => {
      if (isClosed) throw new PairingRefusedError('closed');
      if (!members.isFull(self)) throw new PairingRefusedError('not_a_full_box');
      if (pairing?.isOver === false) throw new PairingRefusedError('already_open');
      pairing = new Pairing(options, type, screen);
      return pairing;
    },
    take: (caller, line) => {
      // Somebody the list knows, a removed one too, is no stranger, and has no way in here.
      if (pairing?.isOver === false && members.standing(caller.id) === 'stranger') {
        return pairing.take(caller, line);
      }
      line.close();
      return nobody;
    },
    close: () => {
      isClosed = true;
      pairing?.cancel();
    },
  };
};
