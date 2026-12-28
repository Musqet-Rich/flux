import { guestFrame, limits } from '@flux/protocol';
import type { Socket } from 'node:net';
import { afterEach, expect, test, vi } from 'vitest';

import { handTime } from '../test/hand-time.ts';
import type { Client } from '../test/relay-client.ts';
import { otherRoom, relayClient } from '../test/relay-client.ts';
import { startRelay } from '../test/start-relay.ts';

// Connections that are dead, slow or too fast, through the real relay with real WebSockets.

afterEach(() => {
  vi.useRealTimers();
});

// Reads until this many bytes have come since the first reading. A chunk goes past the mark by up to
// 64 KB, so what it has too much counts for the next one.
const readerOf = (socket: Socket): ((upTo: number) => Promise<number>) => {
  let bytes = 0;
  return async (upTo) => {
    if (bytes >= upTo) return bytes;
    for await (const chunk of socket.iterator({ destroyOnReturn: false })) {
      bytes += (chunk as Buffer).length;
      if (bytes >= upTo) return bytes;
    }
    throw new TypeError('closed too early');
  };
};

// The next frame of one byte. What comes before it is left out.
const untilTiny = async (host: Client): Promise<unknown> => {
  const message = await host.next();
  return message instanceof Uint8Array && message.length === 5 ? message : untilTiny(host);
};

// Lets the relay hear from everybody who is there: a request of its own goes there and back. The
// guest and the host are told nothing.
const breathe = async (port: number): Promise<void> => {
  expect(await relayClient.status(port, '/v3/none')).toBe(404);
};

test('one that answers no ping is closed, and one that does is not', async () => {
  handTime();
  const port = await startRelay({ pingMs: 50, silentMs: 1000 });
  const guest = await relayClient.guest(port);
  await guest.next();
  await relayClient.bare(port, 'host');
  expect(await guest.next()).toBe('{"type":"host_joined"}');
  for (let step = 0; step < 30; step += 1) {
    vi.advanceTimersByTime(50);
    await breathe(port); // oxlint-disable-line no-await-in-loop -- step by step
  }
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
  await readerOf(host)(frames * limits.frame);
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
  const last = await untilTiny(next);
  expect(last).toEqual(new Uint8Array([0, 0, 0, 1, 1]));
});

test('a guest whose data waits for a sleeping host goes on as soon as the box is back', async () => {
  const port = await startRelay();
  // Connected, and reads nothing.
  const asleep = await relayClient.bare(port, 'host');
  const guest = await relayClient.guest(port);
  for (let sent = 0; sent < 30; sent += 1) guest.send(new Uint8Array(limits.frame));
  guest.send(new Uint8Array([1]));
  const host = await relayClient.host(port);
  expect(await guest.next()).toBe('{"type":"host_left"}');
  expect(await guest.next()).toBe('{"type":"host_joined"}');
  // Without the fix this takes the 30 seconds that `ws` waits for the old host's goodbye.
  const last = await untilTiny(host);
  expect(last).toEqual(new Uint8Array([0, 0, 0, 1, 1]));
  asleep.destroy();
});

test('tiny frames that nobody reads end the connection of the guest, both ways', async () => {
  const port = await startRelay();
  const asleep = await relayClient.bare(port, 'host');
  const sender = await relayClient.bare(port, 'guest');
  const tiny = Buffer.from([0x82, 0x81, 0, 0, 0, 0, 7]);
  sender.write(Buffer.concat(Array.from({ length: 600_000 }, () => tiny)));
  sender.resume();
  // Not `once`: that one fails on the error of writing to a closed connection.
  await new Promise((resolve) => {
    sender.once('close', resolve);
  });
  asleep.destroy();

  const host = await relayClient.host(port, otherRoom);
  const reader = await relayClient.bare(port, 'guest', otherRoom);
  const joined = JSON.parse(String(await host.next())) as { guest: number };
  const sealed = new Uint8Array([7]);
  // What the system takes at once does not wait in the relay, so that is filled up first.
  for (const size of [limits.frame, limits.frame, limits.frame, limits.frame, limits.frame]) {
    host.send(guestFrame.write({ guest: joined.guest, sealed: new Uint8Array(size) }));
  }
  const frame = guestFrame.write({ guest: joined.guest, sealed });
  for (let sent = 0; sent < 20_000; sent += 1) host.send(frame);
  expect(await host.next()).toBe(`{"type":"guest_left","guest":${joined.guest}}`);
  reader.destroy();
});

// Everything sent to the relay before this is there after it. The host and the guest have both
// spoken then, so neither is silent. Gives what the host heard.
const talk = async (host: Client, guest: Client, number: number): Promise<unknown> => {
  host.send(guestFrame.write({ guest: number, sealed: new Uint8Array([9]) }));
  await guest.next();
  guest.send(new Uint8Array([9]));
  return host.next();
};

test('a guest that takes nothing is closed, whatever it says', async () => {
  handTime();
  const port = await startRelay({ silentMs: 500 });
  const host = await relayClient.host(port);
  const deaf = await relayClient.bare(port, 'guest');
  const other = await relayClient.guest(port);
  await host.next();
  await host.next();
  const frame = guestFrame.write({ guest: 1, sealed: new Uint8Array(limits.frame) });
  for (let sent = 0; sent < 6; sent += 1) host.send(frame);
  const heard: unknown[] = [];
  for (let step = 0; step < 30; step += 1) {
    deaf.write(Buffer.from([0x81, 0x82, 0, 0, 0, 0, 0x7b, 0x7d]));
    heard.push(await talk(host, other, 2)); // oxlint-disable-line no-await-in-loop -- step by step
    vi.advanceTimersByTime(50);
  }
  heard.push(await host.next());
  expect(heard).toContain('{"type":"guest_left","guest":1}');
  deaf.destroy();
});

test('a guest that reads slowly but steadily stays, longer than silence would take', async () => {
  handTime();
  const port = await startRelay({ silentMs: 500 });
  const host = await relayClient.host(port);
  const slow = await relayClient.bare(port, 'guest');
  const other = await relayClient.guest(port);
  // This one takes nothing and says nothing, so it shows that the time was long enough.
  const silent = await relayClient.bare(port, 'guest', otherRoom);
  const closed = new Promise((resolve) => {
    silent.once('close', resolve);
  });
  silent.resume();
  await host.next();
  await host.next();
  const frame = guestFrame.write({ guest: 1, sealed: new Uint8Array(limits.frame) });
  for (let sent = 0; sent < 6; sent += 1) host.send(frame);
  const readTo = readerOf(slow);
  // There is always more waiting than the system takes by itself.
  for (let step = 1; step <= 20; step += 1) {
    host.send(frame);
    await talk(host, other, 2); // oxlint-disable-line no-await-in-loop -- step by step
    await readTo(step * limits.frame); // oxlint-disable-line no-await-in-loop -- step by step
    vi.advanceTimersByTime(50);
  }
  await closed;
  // It gets all that was sent.
  expect(await readTo(26 * limits.frame)).toBeGreaterThanOrEqual(26 * limits.frame);
  slow.destroy();
});

// A room whose host reads nothing, with a guest that sends to it for all it is worth, both from one
// address. Resolves when the host is gone.
const stick = async (port: number, name: string): Promise<void> => {
  await relayClient.bare(port, 'host', name, '203.0.113.9');
  const guest = await relayClient.bare(port, 'guest', name, '203.0.113.9');
  const hostLeft = new Promise<void>((resolve) => {
    guest.on('data', (data: Buffer) => {
      if (data.includes('host_left')) resolve();
    });
  });
  const header = Buffer.from([0x82, 0xff, 0, 0, 0, 0, 0, 0x10, 0, 0, 0, 0, 0, 0]);
  const message = Buffer.concat([header, Buffer.alloc(limits.frame)]);
  guest.resume();
  for (let sent = 0; sent < 8; sent += 1) guest.write(message);
  await hostLeft;
  guest.destroy();
};

test('hosts that are stuck are cut for it, and a guest elsewhere is not', async () => {
  const ceilings = { waitingPerAddress: 2 * limits.frame, waitingInRelay: 4 * limits.frame };
  const port = await startRelay(ceilings, { trustProxy: true });
  const host = await relayClient.host(port, otherRoom);
  const guest = await relayClient.guest(port, otherRoom);
  await host.next();
  // More than fit under either ceiling. Those that do fit stay, and are not waited for.
  const rooms = Array.from({ length: 8 }, (_, n) => `${n}`.padStart(22, 'C'));
  const cut = rooms.map((name) => stick(port, name));
  await Promise.any(cut);
  for (const n of [1, 2, 3]) host.send(new Uint8Array([0, 0, 0, 1, n]));
  expect([await guest.next(), await guest.next(), await guest.next()]).toEqual(
    [1, 2, 3].map((n) => new Uint8Array([n])),
  );
  guest.send(new Uint8Array([4]));
  expect(await host.next()).toEqual(new Uint8Array([0, 0, 0, 1, 4]));
});
