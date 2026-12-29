import { expect, test } from 'vitest';

import { attachmentLimits } from './attachment-limits.ts';
import { limits } from './limits.ts';

test('a part stays below the 256 KB of a part of any answer, as base64url too', () => {
  const { part } = attachmentLimits;
  const params = { id: 'x'.repeat(64), from: 1, data: 'A'.repeat((part / 3) * 4), size: 1 };
  expect(JSON.stringify(params).length).toBeLessThan(limits.entry);
});

test('each limit has room for the one below it', () => {
  const { part, file, message, waiting } = attachmentLimits;
  expect([waiting, message, file, part].toSorted((a, b) => b - a)).toEqual([
    waiting,
    message,
    file,
    part,
  ]);
});
