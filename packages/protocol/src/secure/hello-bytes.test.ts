import { expect, test } from 'vitest';

import { ids } from '../ids.ts';
import { limits } from '../limits.ts';
import { helloBytes } from './hello-bytes.ts';
import { utf8 } from './utf8.ts';

const key = 'A'.repeat(43);
const nonce = 'A'.repeat(22);

test('a hello is its JSON and nothing around it, and reads as it was', () => {
  const opening = { key, once: key, nonce, commit: key };
  const answering = { once: key, nonce };
  expect(utf8.decode(helloBytes.opening(opening))).toBe(JSON.stringify({ v: 3, ...opening }));
  expect(utf8.decode(helloBytes.answering(answering))).toBe(JSON.stringify({ v: 3, ...answering }));
  expect(helloBytes.readOpening(helloBytes.opening(opening))).toEqual({ v: 3, ...opening });
  expect(helloBytes.readAnswering(helloBytes.answering(answering))).toEqual({ v: 3, ...answering });
});

test.each([
  ['nothing', new Uint8Array()],
  ['bytes that are no text', new Uint8Array([0xff])],
  ['no JSON', utf8.encode('hello')],
  ['no fields', utf8.encode('{}')],
  ['a leading mark', utf8.encode(`\u{FEFF}{"v":4}`)],
  ['too much', utf8.encode(JSON.stringify({ v: 4, pad: 'x'.repeat(limits.hello) }))],
])('%s is no hello', (_, data) => {
  expect(helloBytes.readOpening(data)).toBeUndefined();
  expect(helloBytes.readAnswering(data)).toBeUndefined();
});

test('every nonce is a new one', () => {
  const [one, two] = [helloBytes.makeNonce(), helloBytes.makeNonce()];
  expect(ids.isSecret(one)).toBe(true);
  expect(one).not.toBe(two);
});
