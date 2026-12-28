import { guestFrame, limits } from '@flux/protocol';
import type { Socket } from 'node:net';
import { expect, test } from 'vitest';

import { relayClient } from '../test/relay-client.ts';
import { startRelay } from '../test/start-relay.ts';

// Connections that are dead, slow or too fast, through the real relay with real WebSockets.

const readBytes = async (socket: Socket, atLeast: number): Promise<void> => {
  let bytes = 0;
  for await (const chunk of socket.iterator({ destroyOnReturn: false })) {
    bytes += (chunk as Buffer).length;
    if (bytes >= atLeast) return;
  }
};

test('one that answers no ping is closed, and one that does is not', async () => {
  const port = await startRelay({ pingMs: 20, silentMs: 500 });
  const guest = await relayClient.guest(port);
  await guest.next();
  await relayClient.bare(port, 'host');
  expect(await guest.next()).toBe('{"type":"host_joined"}');
  // The guest came first and has said nothing since, and it is the host that goes.
  expect(await guest.next()).toBe('{"type":"host_left"}');
  const host = await relayClient.host(port);
  expect(await guest.next()).toBe('{"type":"host_joined"}');
  expect(await host.next()).toBe('{"type":"guest_joined","guest":1}');
});

test('a guest that stops reading is cut off, and another goes on', async () => {
  const port = await startRelay();
  const host = await relayClient.host(port);
  const slow = await relayClient.bare(port, 'guest');
  const other = await relayClient.guest(port);
  await host.next();
  await host.next();
  const frame = guestFrame.write({ guest: 1, sealed: new Uint8Array(limits.frame) });
  for (let sent = 0; sent < 40; sent += 1) host.send(frame);
  expect(await host.next()).toBe('{"type":"guest_left","guest":1}');
  host.send(new Uint8Array([0, 0, 0, 2, 9]));
  expect(await other.next()).toEqual(new Uint8Array([9]));
  slow.destroy();
});

test('a guest that floods a slow host waits, and nothing is lost', async () => {
  const port = await startRelay();
  const host = await relayClient.bare(port, 'host');
  const guest = await relayClient.guest(port);
  const frames = 40;
  for (let sent = 0; sent < frames; sent += 1) guest.send(new Uint8Array(limits.frame));
  await readBytes(host, frames * limits.frame);
  expect(guest.socket.readyState).toBe(WebSocket.OPEN);
  host.destroy();
});

test('a guest that waits for a host goes on when that host breaks off', async () => {
  const port = await startRelay();
  const host = await relayClient.bare(port, 'host');
  const guest = await relayClient.guest(port);
  for (let sent = 0; sent < 40; sent += 1) guest.send(new Uint8Array(limits.frame));
  host.destroy();
  expect(await guest.next()).toBe('{"type":"host_left"}');
  const next = await relayClient.host(port);
  expect(await next.next()).toBe('{"type":"guest_joined","guest":1}');
  guest.send(new Uint8Array([1]));
  let last = await next.next();
  while ((last as Uint8Array).length > 5) last = await next.next(); // oxlint-disable-line no-await-in-loop -- one after the other
  expect(last).toEqual(new Uint8Array([0, 0, 0, 1, 1]));
});
