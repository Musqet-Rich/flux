import { expect, test } from 'vitest';

import golden from './golden/pairing-link.json' with { type: 'json' };
import { pairingLink } from './pairing-link.ts';

test.each(golden.links)('$name', ({ text, reads }) => {
  expect(pairingLink.read(text)).toEqual(reads);
});

test.each(golden.future)('future: $name', ({ text, reads }) => {
  expect(pairingLink.read(text)).toEqual(reads);
});

test.each(golden.notLinks)('refuses $name', ({ text }) => {
  expect(pairingLink.read(text)).toBeUndefined();
});

test('writes the link it reads', () => {
  const texts = golden.links.map(({ text }) => text);
  expect(golden.links.map(({ reads }) => pairingLink.write(reads))).toEqual(texts);
});

test('refuses what is not text, and a text without end', () => {
  expect(pairingLink.read(5)).toBeUndefined();
  expect(pairingLink.read(`https://example.com/${' '.repeat(5000)}`)).toBeUndefined();
});
