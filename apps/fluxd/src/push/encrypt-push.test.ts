import { createECDH } from 'node:crypto';
import { expect, test } from 'vitest';

import { pretendBrowser } from '../../test/pretend-browser.ts';
import { encryptPush } from './encrypt-push.ts';

// RFC 8291, appendix A, as it is there. Keys of a published standard, no secrets.
const example = {
  text: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24', // secrets-allow
  sender: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', // secrets-allow
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', // secrets-allow
  auth: 'BTBZMqHH6r4Tts7J_aSIgg', // secrets-allow
  salt: 'DGv6ra1nlYgDCS1FRnbzlw', // secrets-allow
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN', // secrets-allow
};

test('makes the example of RFC 8291, byte by byte', () => {
  const sender = createECDH('prime256v1');
  sender.setPrivateKey(example.sender, 'base64url');
  const body = encryptPush({
    p256dh: example.p256dh,
    auth: example.auth,
    text: Buffer.from(example.text, 'base64url'),
    sender,
    salt: Buffer.from(example.salt, 'base64url'),
  });
  expect(body.toString('base64url')).toBe(example.body);
});

test('the browser finds the text, and the size of the body says nothing of it', () => {
  const browser = pretendBrowser();
  const bodies = ['', 'short', 'a longer one, with more to say'].map((text) => {
    const body = encryptPush({ ...browser, text: Buffer.from(text), size: 100 });
    expect(browser.open(body)).toBe(text);
    return body;
  });
  expect(new Set(bodies.map((body) => body.length)).size).toBe(1);
});

test('two with the same text have nothing in common', () => {
  const browser = pretendBrowser();
  const [one, two] = [1, 2].map(() => encryptPush({ ...browser, text: Buffer.from('same') }));
  expect(one?.subarray(0, 16)).not.toEqual(two?.subarray(0, 16));
  expect(one?.subarray(21)).not.toEqual(two?.subarray(21));
  // The key of the sender too, which comes after the 21 bytes and is 65 long.
  expect(one?.subarray(21, 86)).not.toEqual(two?.subarray(21, 86));
});

test('takes what fits into one record, and no more', () => {
  const browser = pretendBrowser();
  const most = 4096 - 17;
  expect(browser.open(encryptPush({ ...browser, text: Buffer.alloc(most, 'a') }))).toHaveLength(
    most,
  );
  expect(() => encryptPush({ ...browser, text: Buffer.alloc(most + 1) })).toThrow('too_long');
  expect(() => encryptPush({ ...browser, text: Buffer.alloc(9), size: 8 })).toThrow('too_long');
});

test.each([
  ['a key that is too short', { p256dh: 'BAAA' }],
  ['a point that is not on the curve', { p256dh: Buffer.alloc(65, 4).toString('base64url') }],
  ['a secret that is too short', { auth: 'AAAA' }],
])('refuses %s, and says nothing of it', (_, wrong) => {
  const keys = { ...pretendBrowser(), ...wrong };
  expect(() => encryptPush({ ...keys, text: Buffer.from('x') })).toThrow(
    /^a notification could not be made: bad_keys$/u,
  );
});
