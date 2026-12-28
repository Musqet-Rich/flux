import { expect, test } from 'vitest';

import { channelMessage } from './channel-message.ts';
import { rcFormat } from './rc-format.ts';

test('is a format that a hello can carry', () => {
  const hello = { type: 'hello', version: '3.0.0-rc.1', features: [], clock: 1, rcFormat };
  expect(channelMessage(JSON.stringify(hello))).toEqual({ ok: true, value: hello });
});
