import { afterEach, expect, test, vi } from 'vitest';

import golden from '../golden/host-proof.json' with { type: 'json' };
import { base64url } from './base64url.ts';
import type { HostQuestion } from './host-proof.ts';
import { hostProof } from './host-proof.ts';
import type { KeyPair } from './key-pair.ts';
import { keyPair } from './key-pair.ts';
import { memberId } from './member-id.ts';

interface Host {
  own: KeyPair;
  room: string;
}

const makeHost = async (): Promise<Host> => {
  const own = await keyPair.make();
  return { own, room: await memberId.of(own.publicKey) };
};

const asked = async (room: string, key: string): Promise<HostQuestion> => {
  const question = await hostProof.ask(room, key);
  if (question === undefined) throw new TypeError('the relay did not ask');
  return question;
};

const answered = async (own: KeyPair, prove: string): Promise<string> => {
  const proof = await hostProof.answer(own, prove);
  if (proof === undefined) throw new TypeError('the host did not answer');
  return proof;
};

// The proof with one bit of one byte changed.
const flip = (proof: string, at: number): string => {
  const data = new DataView(base64url.decode(proof).buffer);
  data.setUint8(at, data.getUint8(at) ^ 1);
  return base64url.encode(new Uint8Array(data.buffer));
};

const nextCharacter = (character: string): string => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  return alphabet.charAt(alphabet.indexOf(character) + 1);
};

afterEach(() => {
  vi.restoreAllMocks();
});

test.each(golden.examples)('frozen, the host: $name', async (example) => {
  const { hostSaved, hostKey, prove, 'proof, secrets-allow': proof } = example;
  const own = await keyPair.load(base64url.decode(hostSaved));
  expect(own.publicKey).toBe(hostKey);
  expect(await hostProof.answer(own, prove)).toBe(proof);
});

test.each(golden.examples)('frozen, the relay: $name', async (example) => {
  const { hostKey, room, relaySaved, prove, 'proof, secrets-allow': proof } = example;
  const { privateKey } = await keyPair.load(base64url.decode(relaySaved));
  const publicKey = await crypto.subtle.importKey(
    'raw',
    base64url.decode(prove),
    'X25519',
    true,
    [],
  );
  vi.spyOn(crypto.subtle, 'generateKey').mockResolvedValue({ privateKey, publicKey });
  const question = await asked(room, hostKey);
  expect(question.prove).toBe(prove);
  expect(await question.check(proof)).toBe(true);
});

test('the holder of the key is believed, once', async () => {
  const { own, room } = await makeHost();
  const question = await asked(room, own.publicKey);
  const proof = await answered(own, question.prove);
  expect(await Promise.all([question.check(proof), question.check(proof)])).toEqual([true, false]);
  expect(await question.check(proof)).toBe(false);
});

test('no key that the relay makes for a question can be copied out', async () => {
  const { own, room } = await makeHost();
  const generate = vi.spyOn(crypto.subtle, 'generateKey');
  const read = vi.spyOn(crypto.subtle, 'importKey');
  await asked(room, own.publicKey);
  expect(generate.mock.calls.map(([, copyable]) => copyable)).toEqual([false]);
  const hmac = read.mock.calls.filter(([, , algorithm]) => typeof algorithm === 'object');
  expect(hmac.map(([, , , copyable]) => copyable)).toEqual([false]);
});

test('there is one try for each question', async () => {
  const { own, room } = await makeHost();
  const question = await asked(room, own.publicKey);
  expect(await question.check('')).toBe(false);
  expect(await question.check(await answered(own, question.prove))).toBe(false);
});

test('whoever knows only the public key and the room cannot answer', async () => {
  const [host, thief] = await Promise.all([makeHost(), makeHost()]);
  const question = await asked(host.room, host.own.publicKey);
  const pretended = { publicKey: host.own.publicKey, privateKey: thief.own.privateKey };
  expect(await question.check(await answered(pretended, question.prove))).toBe(false);
});

test('an answer heard earlier does not fit a new question', async () => {
  const { own, room } = await makeHost();
  const [before, now] = await Promise.all([asked(room, own.publicKey), asked(room, own.publicKey)]);
  expect(now.prove).not.toBe(before.prove);
  expect(await now.check(await answered(own, before.prove))).toBe(false);
});

test('a key is asked only for the room that is named after it', async () => {
  const [host, thief] = await Promise.all([makeHost(), makeHost()]);
  expect(await hostProof.ask(host.room, thief.own.publicKey)).toBeUndefined();
});

test('the proof names the room', async () => {
  const [host, other] = await Promise.all([makeHost(), makeHost()]);
  const question = await asked(host.room, host.own.publicKey);
  const misnamed = { publicKey: other.own.publicKey, privateKey: host.own.privateKey };
  expect(await question.check(await answered(misnamed, question.prove))).toBe(false);
});

test.each<[string, (proof: string) => string]>([
  ['with its first bit changed', (proof) => flip(proof, 0)],
  ['with its last bit changed', (proof) => flip(proof, 31)],
  ['that is no base64url', () => '!'],
  // The last character stands for four bits of the proof and two that are left over.
  ['with a stray bit at the end', (proof) => proof.slice(0, -1) + nextCharacter(proof.slice(-1))],
  ['cut in half', (proof) => base64url.encode(base64url.decode(proof).slice(0, 16))],
])('a proof is refused %s', async (_, change) => {
  const { own, room } = await makeHost();
  const question = await asked(room, own.publicKey);
  const proof = await answered(own, question.prove);
  expect(await question.check(change(proof))).toBe(false);
});

test('a host with a key of low order is not asked', async () => {
  const weak = base64url.encode(new Uint8Array(32));
  expect(await hostProof.ask(await memberId.of(weak), weak)).toBeUndefined();
});

test('a host gives no answer to what is no usable key', async () => {
  const { own } = await makeHost();
  expect(await hostProof.answer(own, base64url.encode(new Uint8Array(32)))).toBeUndefined();
  expect(await hostProof.answer(own, 'no key')).toBeUndefined();
});

test('a fault of ours is not taken for a bad key', async () => {
  const { own } = await makeHost();
  const { publicKey } = await keyPair.make();
  vi.spyOn(crypto.subtle, 'importKey').mockRejectedValue(new TypeError('broken'));
  await expect(hostProof.answer(own, publicKey)).rejects.toThrow('broken');
});
