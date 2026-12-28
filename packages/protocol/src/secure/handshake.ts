import type { AnsweringHello, OpeningHello, OtherVersion } from '../handshake-hello.ts';
import { handshakeHello } from '../handshake-hello.ts';
import { handshakeVersion } from '../handshake-version.ts';
import type { Reading } from '../read-json.ts';
import { base64url } from './base64url.ts';
import type { HandshakeInput } from './handshake-secrets.ts';
import { handshakeSecrets } from './handshake-secrets.ts';
import type { KeyPair } from './key-pair.ts';
import { keyPair } from './key-pair.ts';
import { memberId } from './member-id.ts';
import type { SecureChannel } from './secure-channel.ts';
import { secureChannel } from './secure-channel.ts';
import { SecureError } from './secure-error.ts';
import { utf8 } from './utf8.ts';

// How two members open an encrypted channel (3-security, 2.3). The first data each way is a hello,
// as the bytes of its JSON and nothing around it. All that follows is sealed frames.
//
// Whatever the other side sends, nothing here throws. It is `bad`, and the connection is closed.

export interface Secured {
  type: 'secured';
  channel: SecureChannel;
  // See `HandshakeSecrets`.
  digits: string;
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
  finish: (answering: Uint8Array<ArrayBuffer>) => Promise<Secured | FromOtherVersion | Bad>;
}

export interface Caller {
  type: 'caller';
  // Who it says it is. It has proved that when its first frame opens, and not before.
  key: string;
  id: string;
  // Only for a member, a removed one that is to be told so, or anyone while pairing is open. A
  // stranger otherwise gets no answer. `hello` is to be sent before any frame.
  answer: (own: KeyPair) => Promise<(Secured & { hello: Uint8Array<ArrayBuffer> }) | Bad>;
}

const bad: Bad = { type: 'bad' };
const nonceLength = 16;

const makeNonce = (): string =>
  base64url.encode(crypto.getRandomValues(new Uint8Array(nonceLength)));

const write = (hello: OpeningHello | AnsweringHello): Uint8Array<ArrayBuffer> =>
  utf8.encode(JSON.stringify(hello));

const read = <T>(
  data: Uint8Array<ArrayBuffer>,
  reader: (input: unknown) => Reading<T | OtherVersion>,
): T | OtherVersion | undefined => {
  const reading = reader(utf8.decode(data));
  return reading.ok ? reading.value : undefined;
};

const secure = async (input: HandshakeInput): Promise<Secured | Bad> => {
  try {
    const { keys, digits } = await handshakeSecrets(input);
    return { type: 'secured', channel: secureChannel(keys), digits };
  } catch (error) {
    // A key that cannot be used. Anything else is a fault of ours.
    if (error instanceof SecureError) return bad;
    throw error;
  }
};

// The side that connects. `box` is the permanent key of the box, from the member list or the link.
const call = async (own: KeyPair, box: string): Promise<Call> => {
  const once = await keyPair.make();
  const callerNonce = makeNonce();
  const opening = write({
    v: handshakeVersion,
    key: own.publicKey,
    once: once.publicKey,
    nonce: callerNonce,
  });
  let finished = false;
  return {
    hello: opening,
    finish: async (data) => {
      // The same answer a second time would give a second channel with the same keys and counters.
      if (finished) return bad;
      finished = true;
      const answering = data.slice();
      const hello = read(answering, handshakeHello.answering);
      if (hello === undefined) return bad;
      if ('otherVersion' in hello) return { type: 'other_version', v: hello.v };
      return secure({
        side: 'caller',
        own,
        once,
        other: box,
        otherOnce: hello.once,
        callerNonce,
        boxNonce: hello.nonce,
        opening,
        answering,
      });
    },
  };
};

const makeAnswer = async (): Promise<{
  once: KeyPair;
  nonce: string;
  hello: Uint8Array<ArrayBuffer>;
}> => {
  const once = await keyPair.make();
  const nonce = makeNonce();
  return { once, nonce, hello: write({ v: handshakeVersion, once: once.publicKey, nonce }) };
};

// The box that was called.
const receive = async (
  data: Uint8Array<ArrayBuffer>,
): Promise<Caller | (FromOtherVersion & { hello: Uint8Array<ArrayBuffer> }) | Bad> => {
  const opening = data.slice();
  const theirs = read(opening, handshakeHello.opening);
  if (theirs === undefined) return bad;
  if ('otherVersion' in theirs) {
    // Our own hello says our version, and nothing else about us.
    const { hello } = await makeAnswer();
    return { type: 'other_version', v: theirs.v, hello };
  }
  return {
    type: 'caller',
    key: theirs.key,
    id: await memberId.of(theirs.key),
    answer: async (own) => {
      const { once, nonce, hello } = await makeAnswer();
      const secured = await secure({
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
      return secured.type === 'bad' ? secured : { ...secured, hello };
    },
  };
};

export const handshake: { call: typeof call; receive: typeof receive } = { call, receive };
