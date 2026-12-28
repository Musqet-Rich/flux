import { expect, test } from 'vitest';

import golden from '../golden/secure.json' with { type: 'json' };
import { ids } from '../ids.ts';
import { base64url } from './base64url.ts';
import { pairingProof } from './pairing-proof.ts';

const key = (byte: number): string => base64url.encode(new Uint8Array(32).fill(byte));
const box = key(1);
const member = key(2);
const other = key(3);
const minute = 60_000;

const clock = (): { now: () => number; set: (time: number) => void } => {
  let time = 1_000_000;
  return {
    now: () => time,
    set: (next) => {
      time = next;
    },
  };
};

test('frozen: the proof', async () => {
  const { memberKey, boxKey, ...rest } = golden.pairing;
  expect(await pairingProof.make(memberKey, boxKey, rest['secret, secrets-allow'])).toBe(
    rest['proof, secrets-allow'],
  );
});

test('every opening has a new secret that fits a link', () => {
  const [one, two] = [pairingProof.open(box), pairingProof.open(box)];
  expect(ids.isSecret(one.secret)).toBe(true);
  expect(one.secret).not.toBe(two.secret);
});

test('whoever has the link is let through, once', async () => {
  const opened = pairingProof.open(box);
  const proof = await pairingProof.make(member, box, opened.secret);
  expect(await opened.check(member, proof)).toBe(true);
  expect(await opened.check(member, proof)).toBe(false);
  expect(await opened.check(other, await pairingProof.make(other, box, opened.secret))).toBe(false);
});

test('of two with the link at the same moment, one is let through', async () => {
  const opened = pairingProof.open(box);
  const [one, two] = await Promise.all([
    pairingProof.make(member, box, opened.secret),
    pairingProof.make(other, box, opened.secret),
  ]);
  const results = await Promise.all([opened.check(member, one), opened.check(other, two)]);
  expect(results.filter(Boolean)).toHaveLength(1);
});

test('a proof holds for its own two keys and secret only', async () => {
  const opened = pairingProof.open(box);
  const { secret } = opened;
  expect(await opened.check(other, await pairingProof.make(member, box, secret))).toBe(false);
  expect(await opened.check(member, await pairingProof.make(member, other, secret))).toBe(false);
  const wrong = pairingProof.open(box);
  const elsewhere = await pairingProof.make(member, box, secret);
  expect(await wrong.check(member, elsewhere)).toBe(false);
});

test('three wrong tries end it, also all at once', async () => {
  const opened = pairingProof.open(box);
  const right = await pairingProof.make(member, box, opened.secret);
  const tries = [key(9), key(9), 'no proof', right].map((proof) => opened.check(member, proof));
  expect(await Promise.all(tries)).toEqual([false, false, false, false]);
  expect(await opened.check(member, right)).toBe(false);
});

test('after two wrong tries the right one still counts', async () => {
  const opened = pairingProof.open(box);
  expect(await opened.check(member, key(9))).toBe(false);
  expect(await opened.check('no key', key(9))).toBe(false);
  expect(await opened.check(member, await pairingProof.make(member, box, opened.secret))).toBe(
    true,
  );
});

test.each([
  ['just before ten minutes', 10 * minute - 1, true],
  ['at ten minutes', 10 * minute, false],
  ['on a clock that was put back', -1, false],
])('%s', async (_, after, expected) => {
  const { now, set } = clock();
  const start = now();
  const opened = pairingProof.open(box, now);
  const proof = await pairingProof.make(member, box, opened.secret);
  set(start + after);
  expect(await opened.check(member, proof)).toBe(expected);
});

test.each([
  ['', box, 'AAAAAAAAAAAAAAAAAAAAAA'],
  [member, '', 'AAAAAAAAAAAAAAAAAAAAAA'],
  [member, box, 'short'],
])('no proof is made from what is no key or secret', async (own, theirs, secret) => {
  await expect(pairingProof.make(own, theirs, secret)).rejects.toMatchObject({ code: 'bad_key' });
});
