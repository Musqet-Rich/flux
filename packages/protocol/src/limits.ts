// Sizes in bytes of UTF-8 text or of data. What a 3.0 box refuses as too big or too deep it can
// never pass on, so for entries and member records these numbers are as fixed as the shapes.
export const limits: {
  readonly frame: number;
  readonly message: number;
  readonly control: number;
  readonly hello: number;
  readonly entry: number;
  readonly memberRecord: number;
  readonly depth: number;
} = {
  // One sealed frame at the relay (docs/design, 2-messages-versions, 2.1 item 1). The host's side
  // of the relay carries four bytes more, the guest number.
  frame: 1_048_576,
  // One message inside the encrypted channel, once decompressed.
  message: 1_048_576,
  // One control message at the relay.
  control: 4096,
  // One opening message of the handshake, of any version. 3.0 needs 200 bytes; keys that hold
  // against a quantum computer take several thousand.
  hello: 65_536,
  // The whole text of one entry (1-log, 2.2).
  entry: 262_144,
  // The text of one member record. Room for fields that a later 3.x adds.
  memberRecord: 16_384,
  // How many lists and records may sit inside each other in any message or entry.
  depth: 64,
};
