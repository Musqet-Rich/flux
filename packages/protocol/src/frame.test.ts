import { expect, test } from 'vitest';

import { channelMessage } from './channel-message.ts';
import { frame } from './frame.ts';
import golden from './golden/frame.json' with { type: 'json' };

test.each(golden.frames)('$name', ({ text, reads }) => {
  expect(channelMessage(text)).toEqual(reads);
});

test('claims its own types and no others', () => {
  expect(['hello', 'req', 'res', 'live'].every((type) => frame.claims(type))).toBe(true);
  expect(['members', 'constructor', 5].some((type) => frame.claims(type))).toBe(false);
});
