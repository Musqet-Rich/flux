import { pairingLink } from '@flux/protocol';
import { expect, test } from 'vitest';

import { handPage } from '../../test/hand-page.ts';
import { takeLink } from './take-link.ts';

const link = {
  relay: 'https://relay.invalid',
  key: 'A'.repeat(43),
  secret: 'A'.repeat(22),
};

test('a pairing link is taken, and nothing of it stays in the address', () => {
  const page = handPage(pairingLink.write(link));
  expect(takeLink(page)).toEqual(link);
  expect(page.location.href).toBe('https://relay.invalid/');
  // Written over, and not one more step in the history.
  expect(page.history.length).toBe(1);
  expect(takeLink(page)).toBeUndefined();
});

test.each([
  ['cut short', `https://relay.invalid/#${link.key}.AAAA`],
  ['with something after the address', `https://relay.invalid/?x=1#${link.key}.${link.secret}`],
  ['that is something else', 'https://relay.invalid/#hello'],
])('a link %s is said to be bad, and is taken out all the same', (_, href) => {
  const page = handPage(href);
  expect(takeLink(page)).toBe('bad_link');
  expect(page.location.href).toBe('https://relay.invalid/');
});

test.each(['', '#', '#/', '#/session/x'])('an address of the app itself (%s) stays', (hash) => {
  const page = handPage(`https://relay.invalid/${hash}`);
  expect(takeLink(page)).toBeUndefined();
  expect(page.location.href).toBe(`https://relay.invalid/${hash}`);
});
