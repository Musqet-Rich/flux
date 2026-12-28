import { expect, test } from 'vitest';

import golden from './golden/relay-message.json' with { type: 'json' };
import { limits } from './limits.ts';
import { relayMessage } from './relay-message.ts';

test.each(golden.toRelay)('at the relay: $name', ({ text, reads }) => {
  expect(relayMessage.toRelay(text)).toEqual(reads);
});

test.each(golden.fromRelay)('from the relay: $name', ({ text, reads }) => {
  expect(relayMessage.fromRelay(text)).toEqual(reads);
});

test('a control message has a size limit', () => {
  const text = JSON.stringify({ type: 'x', pad: 'x'.repeat(limits.control) });
  expect(relayMessage.toRelay(text)).toEqual({ ok: false, refusal: 'too_long' });
  expect(relayMessage.fromRelay(text)).toEqual({ ok: false, refusal: 'too_long' });
});

test('names from the prototype are unknown like any other', () => {
  for (const type of ['constructor', '__proto__', 'toString']) {
    const text = `{"type":"${type}"}`;
    expect(relayMessage.toRelay(text)).toEqual({ ok: true, value: { type: 'unknown' } });
    expect(relayMessage.fromRelay(text)).toEqual({ ok: true, value: { type: 'unknown' } });
  }
});
