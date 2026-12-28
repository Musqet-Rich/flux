import { expect, test } from 'vitest';

import golden from './golden/handshake-hello.json' with { type: 'json' };
import { handshakeHello } from './handshake-hello.ts';
import { limits } from './limits.ts';

const sized = (pad: number): string => JSON.stringify({ v: 4, key: 'x'.repeat(pad) });

test.each(golden.opening)('opening: $name', ({ text, reads }) => {
  expect(handshakeHello.opening(text)).toEqual(reads);
});

test.each(golden.answering)('answering: $name', ({ text, reads }) => {
  expect(handshakeHello.answering(text)).toEqual(reads);
});

test('the hello of a later version may be long', () => {
  const room = limits.hello - sized(0).length;
  for (const read of [handshakeHello.opening, handshakeHello.answering]) {
    expect(read(sized(room))).toEqual({ ok: true, value: { v: 4, otherVersion: true } });
    expect(read(sized(room + 1))).toEqual({ ok: false, refusal: 'too_long' });
  }
});
