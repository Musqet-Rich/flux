import { beforeAll, expect, test } from 'vitest';

import golden from '../golden/secure.json' with { type: 'json' };
import { base64url } from './base64url.ts';
import type { HandshakeInput, HandshakeSecrets } from './handshake-secrets.ts';
import { handshakeSecrets } from './handshake-secrets.ts';
import { keyPair } from './key-pair.ts';
import type { SecureChannel } from './secure-channel.ts';
import { secureChannel } from './secure-channel.ts';
import { utf8 } from './utf8.ts';

type Example = (typeof golden.handshakes)[number];
type Changes = Partial<HandshakeInput>;

const load = (saved: string) => keyPair.load(base64url.decode(saved));

const fromExample = async (
  example: Example,
): Promise<{ caller: HandshakeInput; box: HandshakeInput }> => {
  const [caller, callerOnce, box, boxOnce] = await Promise.all(
    [
      example.callerSaved,
      example.callerOnceSaved,
      example.boxSaved,
      example['boxOnceSaved, secrets-allow'],
    ].map((saved) => load(saved)),
  );
  if (!caller || !callerOnce || !box || !boxOnce) throw new TypeError('no keys');
  const shared = {
    callerNonce: example.callerNonce,
    boxNonce: example.boxNonce,
    opening: utf8.encode(example['opening, secrets-allow']),
    answering: utf8.encode(example['answering, secrets-allow']),
  };
  return {
    caller: {
      ...shared,
      side: 'caller',
      own: caller,
      once: callerOnce,
      other: box.publicKey,
      otherOnce: boxOnce.publicKey,
    },
    box: {
      ...shared,
      side: 'box',
      own: box,
      once: boxOnce,
      other: caller.publicKey,
      otherOnce: callerOnce.publicKey,
    },
  };
};

const openAll = (channel: SecureChannel, frames: Example['fromBox']): Promise<string[]> =>
  Promise.all(frames.map((one) => channel.open(base64url.decode(one['frame, secrets-allow']))));

const sealAll = (channel: SecureChannel, frames: Example['fromBox']): Promise<string[]> =>
  Promise.all(frames.map(async ({ message }) => base64url.encode(await channel.seal(message))));

const messages = (frames: Example['fromBox']): string[] => frames.map(({ message }) => message);

// Another platform may pack the same text in another way, so a packed frame is only held to open.
const unpacked = (texts: string[], frames: Example['fromBox']): string[] =>
  texts.filter((_, at) => frames[at]?.deflated === false);

const frameTexts = (frames: Example['fromBox']): string[] =>
  frames.map((one) => one['frame, secrets-allow']);

let caller: HandshakeInput;
let box: HandshakeInput;
let expected: HandshakeSecrets;

beforeAll(async () => {
  const [example] = golden.handshakes;
  if (example === undefined) throw new TypeError('no example');
  ({ caller, box } = await fromExample(example));
  expected = await handshakeSecrets(box);
});

test.each(golden.handshakes)('frozen: $name', async (example) => {
  const inputs = await fromExample(example);
  const [atCaller, atBox] = await Promise.all([
    handshakeSecrets(inputs.caller),
    handshakeSecrets(inputs.box),
  ]);
  expect([atCaller.digits, atBox.digits]).toEqual([example.digits, example.digits]);

  const [callerEnd, boxEnd] = [secureChannel(atCaller.keys), secureChannel(atBox.keys)];
  const { fromCaller, fromBox } = example;
  expect(await openAll(boxEnd, fromCaller)).toEqual(messages(fromCaller));
  expect(await openAll(callerEnd, fromBox)).toEqual(messages(fromBox));
  expect(unpacked(await sealAll(callerEnd, fromCaller), fromCaller)).toEqual(
    unpacked(frameTexts(fromCaller), fromCaller),
  );
  expect(unpacked(await sealAll(boxEnd, fromBox), fromBox)).toEqual(
    unpacked(frameTexts(fromBox), fromBox),
  );
});

const changed = async (what: string): Promise<Changes> => {
  const other = await keyPair.make();
  const all: Record<string, Changes> = {
    'the permanent key of the caller': { own: other },
    'the one-time key of the caller': { once: other },
    'the permanent key of the box': { other: other.publicKey },
    'the one-time key of the box': { otherOnce: other.publicKey },
    'the nonce of the caller': { callerNonce: caller.boxNonce },
    'the nonce of the box': { boxNonce: caller.callerNonce },
    'the opening hello': { opening: utf8.encode('{}') },
    'the answering hello': { answering: utf8.encode('{}') },
    'where one hello ends and the next begins': {
      opening: caller.opening.slice(0, -1),
      answering: new Uint8Array([...caller.opening.slice(-1), ...caller.answering]),
    },
  };
  return all[what] ?? {};
};

test.each([
  'the permanent key of the caller',
  'the one-time key of the caller',
  'the permanent key of the box',
  'the one-time key of the box',
  'the nonce of the caller',
  'the nonce of the box',
  'the opening hello',
  'the answering hello',
  'where one hello ends and the next begins',
])('%s decides the keys and the digits', async (what) => {
  const made = await handshakeSecrets({ ...caller, ...(await changed(what)) });
  expect(made.digits).not.toBe(expected.digits);
  const frame = await secureChannel(made.keys).seal('hi');
  await expect(secureChannel(expected.keys).open(frame)).rejects.toMatchObject({
    code: 'not_genuine',
  });
});

// The permanent key of the box by itself: this one gives the same shared secret, since X25519
// leaves out the highest bit.
test('another way to write the key of the box gives other keys', async () => {
  const bytes = base64url.decode(caller.other);
  bytes[31] = Number(bytes[31]) | 0x80;
  const made = await handshakeSecrets({ ...caller, other: base64url.encode(bytes) });
  expect(made.digits).not.toBe(expected.digits);
});

test('the keys can be used for one thing only and never copied', () => {
  const { send, receive } = expected.keys;
  expect([send.usages, receive.usages]).toEqual([['encrypt'], ['decrypt']]);
  expect([send.extractable, receive.extractable]).toEqual([false, false]);
  expect(send.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
});

test('a key of low order is refused, whichever it is', async () => {
  const weak = base64url.encode(new Uint8Array(32));
  await expect(handshakeSecrets({ ...box, other: weak })).rejects.toMatchObject({
    code: 'weak_key',
  });
  await expect(handshakeSecrets({ ...box, otherOnce: weak })).rejects.toMatchObject({
    code: 'weak_key',
  });
});

// Digits made from the public key alone, as first designed: SHA-256, first four bytes, modulo a
// million. Someone who has seen a key finds another with the same digits in seconds. These two were
// found that way.
const oldDigits = async (key: string): Promise<number> => {
  const hash = await crypto.subtle.digest('SHA-256', base64url.decode(key));
  return new DataView(hash).getUint32(0) % 1_000_000;
};
const twins = [
  'MC4CAQAwBQYDK2VuBCIEIM8oncUsq9hIPTx25kGITfYePCFKff94ogvDWgc0nDgR', // secrets-allow
  'MC4CAQAwBQYDK2VuBCIEILvvx4faGgLRGqxo6oikVJcrQf5lRwJeTCZiXpWiBzbs', // secrets-allow
];

test('a key made to fit the digits of another gets digits of its own', async () => {
  const members = await Promise.all(twins.map((saved) => load(saved)));
  const old = await Promise.all(members.map(({ publicKey }) => oldDigits(publicKey)));
  expect(old).toEqual([976_288, 976_288]);
  const made = await Promise.all(
    members.map(({ publicKey }) => handshakeSecrets({ ...box, other: publicKey })),
  );
  expect(new Set(made.map(({ digits }) => digits)).size).toBe(2);
});
