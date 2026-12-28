import { expect, test } from 'vitest';

import { fakeSocket } from '../test/fake-socket.ts';
import { Outbox } from './outbox.ts';
import { socketPeer } from './socket-peer.ts';

const long = new Uint8Array(100_000);

test('an end says why, after what was sent just before', () => {
  const { socket, got } = fakeSocket();
  const peer = socketPeer(socket, new Outbox(socket, () => {}));
  peer.send('{}');
  peer.end('replaced');
  peer.send('{}');
  expect(got).toEqual([{ data: '{}', binary: false, fin: true }, [4001, 'replaced']]);
});

test.each(['end', 'cut'] as const)('%s forgets what waits, and does not wait for it', (how) => {
  const { socket, got } = fakeSocket();
  const peer = socketPeer(socket, new Outbox(socket, () => {}));
  let gone = 0;
  peer.send(long, {
    gone: () => {
      gone += 1;
    },
  });
  peer[how]('dropped');
  expect(gone).toBe(1);
  expect(got.at(-1)).toBe('terminate');
});
