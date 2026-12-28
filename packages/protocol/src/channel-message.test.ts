import { expect, test } from 'vitest';

import { channelMessage } from './channel-message.ts';
import golden from './golden/door-message.json' with { type: 'json' };
import { limits } from './limits.ts';

test.each(golden.messages)('$name', ({ text, reads }) => {
  expect(channelMessage(text)).toEqual(reads);
});

test('has a size limit', () => {
  const text = JSON.stringify({ type: 'removed', pad: 'x'.repeat(limits.message) });
  expect(channelMessage(text)).toEqual({ ok: false, refusal: 'too_long' });
});
