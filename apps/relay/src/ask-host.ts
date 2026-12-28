// How a host shows that it holds the private key behind a room's name (2-messages-versions, 2.2).
// The relay gives a one-time key; only the relay and the holder can work out the answer.
export interface HostQuestion {
  // The one-time public key.
  prove: string;
  // Whether this is the answer to this question, for this room.
  check: (proof: string) => Promise<boolean>;
}

// Gives nothing if the key does not hash to the room's name.
export type AskHost = (room: string, key: string) => Promise<HostQuestion | undefined>;
