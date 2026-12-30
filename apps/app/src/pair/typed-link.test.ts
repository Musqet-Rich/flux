import { pairingLink } from '@flux/protocol';
import { expect, test } from 'vitest';

import { handPage } from '../../test/hand-page.ts';
import { typedLink } from './typed-link.ts';

const link = { relay: 'https://relay.invalid', key: 'A'.repeat(43), secret: 'A'.repeat(22) };
const page = handPage('https://relay.invalid/');

test('a link of this address is read as it is when it is opened, also with space around it', () => {
  expect(typedLink(page, pairingLink.write(link))).toEqual(link);
  expect(typedLink(page, ` ${pairingLink.write(link)}\n`)).toEqual(link);
});

test.each([
  ['nothing', ''],
  ['other text', 'hello'],
  ['the secret alone', `${link.key}.${link.secret}`],
  ['a link cut short', `https://relay.invalid/#${link.key}.AAAA`],
  ['one of another address', pairingLink.write({ ...link, relay: 'https://other.invalid' })],
  ['one of another port', pairingLink.write({ ...link, relay: 'https://relay.invalid:8443' })],
  ['one without https', `http://relay.invalid/#${link.key}.${link.secret}`],
  ['a script', `javascript:alert(1)//#${link.key}.${link.secret}`],
])('%s is none', (_, text) => {
  expect(typedLink(page, text)).toBeUndefined();
});
