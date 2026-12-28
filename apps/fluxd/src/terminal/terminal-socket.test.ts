import { Socket } from 'node:net';
import { expect, test } from 'vitest';

import { terminalSocket } from './terminal-socket.ts';

test('a letter that comes in two halves is one letter, and only a line break ends a line', async () => {
  const socket = new Socket();
  const taken = Promise.withResolvers<unknown>();
  terminalSocket.read(socket, taken.resolve);
  const message = { say: '\u20AC\u2028\r\n' };
  const bytes = Buffer.from(`${JSON.stringify(message)}\n`);
  for (const part of [bytes.subarray(0, 9), bytes.subarray(9)]) socket.push(part);
  expect(await taken.promise).toEqual(message);
  socket.destroy();
});
