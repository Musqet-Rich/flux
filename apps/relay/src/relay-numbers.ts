import { limits } from '@flux/protocol';

// The relay's own numbers. None is frozen (2-messages-versions, 2.1 and 2.2).
export interface RelayNumbers {
  guests: number;
  guestsPerAddress: number;
  lastGuest: number;
  connectionsPerMinute: number;
  openPerAddress: number;
  waitingForGuest: number;
  waitingForHost: number;
  mostForHost: number;
  waitingPerAddress: number;
  waitingInRelay: number;
  joinMs: number;
  pingMs: number;
  silentMs: number;
  goodbyeMs: number;
}

export const relayNumbers: RelayNumbers = {
  // Per room, and how many of them from one address.
  guests: 32,
  guestsPerAddress: 16,
  // The highest number for a guest that four bytes hold.
  lastGuest: 0xff_ff_ff_ff,
  // Per address: new ones a minute, and open at one time. A home with ten boxes has about 60 open.
  connectionsPerMinute: 30,
  openPerAddress: 128,
  // What may wait in memory, in bytes and 1 KB more for each message (`frameCost`).
  //
  // For one guest: many pages of 256 KB, which are asked for one at a time per log or file.
  waitingForGuest: 8 * limits.frame,
  // From one guest for its host. Past the first it is not read from. Past the second it is cut:
  // what had been read before is at most one whole frame and one read of 64 KB, and that is under
  // 3 MiB unless its frames are too small to be sealed ones.
  waitingForHost: limits.frame / 4,
  mostForHost: 4 * limits.frame,
  // For all connections of one address, and for the whole relay. Eight addresses that do their
  // worst are needed to reach the second, and a small server has that much. Outside both is a
  // message of which only a part has come: `ws` holds up to one frame for each open connection, so
  // up to 128 MiB for one address. A time limit would cut an honest phone on a slow line.
  waitingPerAddress: 32 * limits.frame,
  waitingInRelay: 256 * limits.frame,
  joinMs: 10_000,
  pingMs: 30_000,
  silentMs: 75_000,
  // How long the others get to say goodbye when the relay stops.
  goodbyeMs: 1000,
};
