import { expect, test } from 'vitest';

import golden from './golden/handshake-hello.json' with { type: 'json' };
import { handshakeHello } from './handshake-hello.ts';

test.each(golden.opening)('opening: $name', ({ text, reads }) => {
  expect(handshakeHello.opening(text)).toEqual(reads);
});

test.each(golden.answering)('answering: $name', ({ text, reads }) => {
  expect(handshakeHello.answering(text)).toEqual(reads);
});
