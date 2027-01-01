import { expect, test } from 'vitest';

import { ownAttribute } from './own-attribute.ts';

test.each([
  ['width', '10em', '10em'],
  ['width', '10.1em', undefined],
  ['width', '0.1px', '0.0063em'],
  ['width', '-0.1em', undefined],
  ['width', '50%', undefined],
  ['lspace', '-1em', undefined],
  ['height', '+0.3em', undefined],
  ['minsize', '11em', undefined],
  ['voffset', '-1em', '-1em'],
  ['voffset', '-1.1em', undefined],
  ['voffset', '1.1em', undefined],
  ['mathsize', '70%', '70%'],
  ['mathsize', '10%', undefined],
  ['mathsize', '11em', undefined],
  ['scriptlevel', '3', undefined],
  ['href', '1em', undefined],
])('%s of %s is %s', (name, value, own) => {
  expect(ownAttribute(name, value)).toBe(own);
});
