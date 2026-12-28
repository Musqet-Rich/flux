import { afterEach, expect, test, vi } from 'vitest';

import { channelMessage } from '../channel-message.ts';
import golden from '../golden/secure.json' with { type: 'json' };
import { base64url } from './base64url.ts';
import { pairingProof } from './pairing-proof.ts';

const key = (byte: number): string => base64url.encode(new Uint8Array(32).fill(byte));
const box = key(1);
const member = key(2);
const other = key(3);
const secret = 'A'.repeat(22);

afterEach(() => {
  vi.restoreAllMocks();
});

test('frozen: the proof', async () => {
  const { memberKey, boxKey, ...rest } = golden.pairing;
  expect(await pairingProof.make(memberKey, boxKey, rest['secret, secrets-allow'])).toBe(
    rest['proof, secrets-allow'],
  );
});

test('a proof holds for its own two keys and secret only', async () => {
  const proof = await pairingProof.make(member, box, secret);
  expect(await pairingProof.fits(proof, { secret, member, box })).toBe(true);
  expect(await pairingProof.fits(proof, { secret, member: other, box })).toBe(false);
  expect(await pairingProof.fits(proof, { secret, member, box: other })).toBe(false);
  expect(await pairingProof.fits(proof, { secret: `${'B'.repeat(21)}A`, member, box })).toBe(false);
});

test('a proof is written in one way only', async () => {
  const proof = await pairingProof.make(member, box, secret);
  // The last character stands for four bits of the proof and two that are left over.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const stray = alphabet.charAt(alphabet.indexOf(proof.slice(-1)) + 1);
  const changed = proof.slice(0, -1) + stray;
  expect(await pairingProof.fits(changed, { secret, member, box })).toBe(false);
});

test.each(['', '!', '!'.repeat(43), 'no proof'])('%o is no proof', async (proof) => {
  expect(await pairingProof.fits(proof, { secret, member, box })).toBe(false);
});

test('nothing fits for what is no key', async () => {
  expect(await pairingProof.fits(key(9), { secret, member: '!', box })).toBe(false);
});

test('the secret cannot be copied out of the key made from it', async () => {
  const read = vi.spyOn(crypto.subtle, 'importKey');
  const proof = await pairingProof.make(member, box, secret);
  await pairingProof.fits(proof, { secret, member, box });
  expect(read.mock.calls.map(([, , , copyable]) => copyable)).toEqual([false, false]);
});

test.each([
  ['', box, 'AAAAAAAAAAAAAAAAAAAAAA'],
  [member, '', 'AAAAAAAAAAAAAAAAAAAAAA'],
  [member, box, 'short'],
])('no proof is made from what is no key or secret', async (own, theirs, given) => {
  await expect(pairingProof.make(own, theirs, given)).rejects.toMatchObject({ code: 'bad_key' });
});

test('the pair message reads as one, and leaves out what is not given', async () => {
  const parts = { own: member, box, reveal: key(4) };
  const proof = await pairingProof.make(member, box, secret);
  const least = { type: 'pair', proof, reveal: key(4) };
  expect(channelMessage(await pairingProof.write({ secret }, parts))).toStrictEqual({
    ok: true,
    value: least,
  });
  const text = await pairingProof.write({ secret, name: 'Box', as: 'box' }, parts);
  expect(channelMessage(text)).toStrictEqual({
    ok: true,
    value: { ...least, name: 'Box', as: 'box' },
  });
});
