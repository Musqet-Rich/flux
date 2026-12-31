export type Bytes = Uint8Array<ArrayBuffer>;

export interface Pair {
  readonly publicKey: Bytes;
  readonly privateKey: CryptoKey;
}

export interface Channel {
  seal: (plain: Bytes) => Promise<Bytes>;
  // Nothing for what is meant for another device.
  open: (data: Bytes) => Promise<Bytes | null>;
}

// What is used of V2's own `@flux/protocol`, which is loaded when the test runs.
export interface V2Protocol {
  protocolVersion: number;
  base64url: { encode: (data: Bytes) => string; decode: (text: string) => Bytes };
  frame: {
    kind: { handshake: number };
    encode: (frame: { kind: number; payload: Bytes }) => Bytes;
    decode: (data: Bytes) => { payload: Uint8Array };
  };
  handshake: {
    generateKeyPair: (isKept?: boolean) => Promise<Pair>;
    nonce: () => Bytes;
    derive: (of: object) => Promise<object>;
  };
  pairing: {
    parse: (fragment: string) => { boxPub: Bytes; secret: Bytes } | null;
    proof: (secret: Bytes, device: Bytes, box: Bytes) => Promise<Bytes>;
  };
  room: { id: (box: Bytes) => Promise<string>; fingerprint: (device: Bytes) => Promise<Bytes> };
  createChannel: (of: object) => Channel;
}
