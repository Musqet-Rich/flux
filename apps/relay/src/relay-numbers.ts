import { limits } from '@flux/protocol';

// The relay's own numbers. None is frozen (2-messages-versions, 2.1 and 2.2).
export interface RelayNumbers {
  guests: number;
  guestsPerAddress: number;
  connectionsPerMinute: number;
  openPerAddress: number;
  unsentToGuest: number;
  unsentFromGuest: number;
  joinMs: number;
  pingMs: number;
  silentMs: number;
  goodbyeMs: number;
}

export const relayNumbers: RelayNumbers = {
  // Per room, and how many of them from one address.
  guests: 32,
  guestsPerAddress: 16,
  // Per address: new ones a minute, and open at one time. A home with ten boxes has about 60 open.
  connectionsPerMinute: 30,
  openPerAddress: 128,
  // Bytes. Room for many pages of 256 KB, which are asked for one at a time per log or file.
  unsentToGuest: 8 * limits.frame,
  unsentFromGuest: limits.frame / 4,
  joinMs: 10_000,
  pingMs: 30_000,
  silentMs: 75_000,
  // How long the others get to say goodbye when the relay stops.
  goodbyeMs: 1000,
};
