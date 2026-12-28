import { commitment } from './commitment.ts';
import { handshakeSecrets } from './handshake-secrets.ts';
import { helloBytes } from './hello-bytes.ts';
import type { KeyPair } from './key-pair.ts';
import { keyPair } from './key-pair.ts';
import { memberId } from './member-id.ts';
import type { Newcomer } from './pairing-proof.ts';
import { pairingProof } from './pairing-proof.ts';
import type { SecureChannel } from './secure-channel.ts';
import { secureChannel } from './secure-channel.ts';

// How two members open an encrypted channel (3-security, 2.3). The first data each way is a hello,
// as the bytes of its JSON and nothing around it. All that follows is sealed frames.
//
// Whatever the other side sends, nothing here throws. It is `bad`, and the connection is closed.

// What the side that connected has.
export interface Called {
  type: 'secured';
  channel: SecureChannel;
  // For a new member. Send `frame` first and only then show `digits`. A new try is a new connection
  // with a new link, never by itself (3-security, 3.1).
  pair: (newcomer: Newcomer) => Promise<{ frame: Uint8Array<ArrayBuffer>; digits: string }>;
}

// What the box that was called has.
export interface Answered {
  type: 'secured';
  // The permanent key of the caller.
  key: string;
  // Seals nothing before the first frame of the caller has opened.
  channel: SecureChannel;
  // To be sent before any frame.
  hello: Uint8Array<ArrayBuffer>;
  // The digits, once a `pair` has brought `reveal`. Nothing if that does not fit the caller's hello.
  // `openPairing` asks for them.
  digits: (reveal: string) => Promise<string | undefined>;
}

// The other side speaks another version, and one of the two has to be updated.
export interface FromOtherVersion {
  type: 'other_version';
  v: number;
}

export interface Bad {
  type: 'bad';
}

export interface Call {
  // To send first.
  hello: Uint8Array<ArrayBuffer>;
  // Takes the box's hello, once. That it is the right box shows when its first frame opens.
  finish: (answering: Uint8Array<ArrayBuffer>) => Promise<Called | FromOtherVersion | Bad>;
}

export interface Caller {
  type: 'caller';
  // Who it says it is. It has proved that when its first frame opens, and not before.
  key: string;
  id: string;
  // Only for a member, or a removed one that is to be told so. A stranger gets no answer, except
  // while pairing is open, from `openPairing`.
  answer: (own: KeyPair) => Promise<Answered | Bad>;
}

const bad: Bad = { type: 'bad' };

// What both hellos have of their own, new for every connection.
const fresh = async (): Promise<{ once: KeyPair; nonce: string }> => ({
  once: await keyPair.make(),
  nonce: helloBytes.makeNonce(),
});

// The side that connects. `box` is the permanent key of the box, from the member list or the link.
const call = async (own: KeyPair, box: string): Promise<Call> => {
  const { once, nonce } = await fresh();
  const reveal = commitment.make();
  const opening = helloBytes.opening({
    key: own.publicKey,
    once: once.publicKey,
    nonce,
    commit: await commitment.of(reveal),
  });
  let finished = false;
  return {
    hello: opening,
    finish: async (data) => {
      // The same answer a second time would give a second channel with the same keys and counters.
      // And a second answer would come from someone who may know `reveal`.
      if (finished) return bad;
      finished = true;
      const answering = data.slice();
      const theirs = helloBytes.readAnswering(answering);
      if (theirs === undefined) return bad;
      if ('otherVersion' in theirs) return { type: 'other_version', v: theirs.v };
      const secrets = await handshakeSecrets({
        side: 'caller',
        own,
        once,
        other: box,
        otherOnce: theirs.once,
        callerNonce: nonce,
        boxNonce: theirs.nonce,
        opening,
        answering,
      });
      if (secrets === undefined) return bad;
      const channel = secureChannel({ keys: secrets.keys, waits: false });
      return {
        type: 'secured',
        channel,
        pair: async (newcomer) => {
          const message = await pairingProof.write(newcomer, { own: own.publicKey, box, reveal });
          const frame = await channel.seal(message);
          return { frame, digits: await secrets.digits(reveal) };
        },
      };
    },
  };
};

// The box that was called.
const receive = async (
  data: Uint8Array<ArrayBuffer>,
): Promise<Caller | (FromOtherVersion & { hello: Uint8Array<ArrayBuffer> }) | Bad> => {
  const opening = data.slice();
  const theirs = helloBytes.readOpening(opening);
  if (theirs === undefined) return bad;
  if ('otherVersion' in theirs) {
    // Our own hello says our version, and nothing else about us.
    const { once, nonce } = await fresh();
    const hello = helloBytes.answering({ once: once.publicKey, nonce });
    return { type: 'other_version', v: theirs.v, hello };
  }
  return {
    type: 'caller',
    key: theirs.key,
    id: await memberId.of(theirs.key),
    answer: async (own) => {
      const { once, nonce } = await fresh();
      const hello = helloBytes.answering({ once: once.publicKey, nonce });
      const secrets = await handshakeSecrets({
        side: 'box',
        own,
        once,
        other: theirs.key,
        otherOnce: theirs.once,
        callerNonce: theirs.nonce,
        boxNonce: nonce,
        opening,
        answering: hello,
      });
      if (secrets === undefined) return bad;
      return {
        type: 'secured',
        key: theirs.key,
        channel: secureChannel({ keys: secrets.keys, waits: true }),
        hello,
        digits: async (reveal) =>
          (await commitment.fits(theirs.commit, reveal)) ? secrets.digits(reveal) : undefined,
      };
    },
  };
};

export const handshake: { call: typeof call; receive: typeof receive } = { call, receive };
