import { expect, test } from 'vitest';

import type { Guest } from '../test/fake-rooms.ts';
import { addGuest, addHost, frame, numbers } from '../test/fake-rooms.ts';
import type { Rooms } from './create-rooms.ts';
import { createRooms } from './create-rooms.ts';

// What may wait in memory, and who pays for too much. The rest of a room's rules are in
// create-rooms.test.ts.

test('a guest that does not read is cut off, and the others are not', () => {
  const rooms = createRooms(numbers);
  const host = addHost(rooms);
  const [slow, other] = [addGuest(rooms), addGuest(rooms)];
  host.peer.got.length = 0;
  // Tiny ones count too: 1025 each.
  host.member.receive(frame(1, 1));
  host.member.receive(frame(1, 2));
  expect(slow.peer.got).toEqual([[1], [2]]);
  host.member.receive(frame(1, 3));
  host.member.receive(frame(2, 3));
  expect(slow.peer.got).toEqual([[1], [2], 'cut']);
  expect(host.peer.got).toEqual([{ type: 'guest_left', guest: 1 }]);
  expect(other.peer.got).toEqual([[3]]);
  other.peer.flush();
  expect(rooms.waiting()).toBe(0);
});

test('a guest that sends faster than the host reads has to wait, and only that one', () => {
  const rooms = createRooms(numbers);
  const host = addHost(rooms);
  const [fast, other] = [addGuest(rooms), addGuest(rooms)];
  fast.member.receive(new Uint8Array(1));
  fast.member.receive(new Uint8Array(1));
  expect(fast.peer.got).toEqual([]);
  fast.member.receive(new Uint8Array(1));
  other.member.receive(new Uint8Array(1));
  expect(fast.peer.got).toEqual(['pause']);
  expect(other.peer.got).toEqual([]);
  host.peer.flush();
  expect(fast.peer.got.at(-1)).toBe('resume');
  expect(rooms.waiting()).toBe(0);
  // Everything has gone, so it starts from nothing again.
  fast.peer.got.length = 0;
  fast.member.receive(new Uint8Array(1900));
  expect(fast.peer.got).toEqual([]);
});

test('a guest whose data keeps coming all the same is cut off, and its data forgotten', () => {
  const rooms = createRooms(numbers);
  addHost(rooms);
  const [fast, other] = [addGuest(rooms), addGuest(rooms)];
  other.member.receive(new Uint8Array(1));
  for (let sent = 0; sent < 4; sent += 1) fast.member.receive(new Uint8Array(1));
  expect(fast.peer.got).not.toContain('cut');
  fast.member.receive(new Uint8Array(1));
  expect(fast.peer.got).toContain('cut');
  expect(rooms.waiting()).toBe(1025);
});

test('what waited for a replaced host is forgotten, and its guests go on at once', () => {
  const rooms = createRooms(numbers);
  const old = addHost(rooms);
  const guest = addGuest(rooms);
  guest.member.receive(new Uint8Array(2000));
  expect(guest.peer.got).toEqual(['pause']);
  const host = addHost(rooms);
  expect(guest.peer.got).toContain('resume');
  expect(rooms.waiting()).toBe(0);
  // Late news from the old one does not lower what waits for the new one.
  guest.member.receive(new Uint8Array(2000));
  old.peer.flush();
  expect(rooms.waiting()).toBe(3024);
  host.peer.flush();
  expect(rooms.waiting()).toBe(0);
});

test('past the ceiling of an address its largest waiter is cut, and nobody elsewhere', () => {
  const rooms = createRooms({ ...numbers, waitingPerAddress: 4500 });
  const host = addHost(rooms);
  const [large, small] = [addGuest(rooms, 'a'), addGuest(rooms, 'a')];
  const elsewhere = addGuest(rooms, 'b');
  host.member.receive(frame(3, ...Array.from({ length: 1900 }, () => 0)));
  large.member.receive(new Uint8Array(1900));
  host.member.receive(frame(2, 1));
  expect(large.peer.got).not.toContain('cut');
  // Together 2924 and twice 1025.
  small.member.receive(new Uint8Array(1));
  expect(large.peer.got).toContain('cut');
  expect(small.peer.got).not.toContain('cut');
  expect(elsewhere.peer.got).not.toContain('cut');
});

test('past the ceiling of the relay the address with most pays, with its largest waiter', () => {
  const rooms = createRooms({ ...numbers, guestsPerAddress: 9, guests: 9, waitingInRelay: 6000 });
  const host = addHost(rooms);
  const one = addGuest(rooms, 'a');
  const many = [addGuest(rooms, 'b'), addGuest(rooms, 'b'), addGuest(rooms, 'b')];
  host.member.receive(frame(1, ...Array.from({ length: 900 }, () => 0)));
  host.member.receive(frame(2, 1));
  host.member.receive(frame(3, 1, 2));
  host.member.receive(frame(4, 1));
  expect(rooms.waiting()).toBe(1924 + 1025 + 1026 + 1025);
  host.member.receive(frame(4, 1));
  const cut = [one, ...many].map(({ peer }) => peer.got.includes('cut'));
  expect(cut).toEqual([false, false, false, true]);
  expect(rooms.waiting()).toBeLessThanOrEqual(6000);
});

test('a guest for whom nothing waits gets its frame, however full the relay is', () => {
  const rooms = createRooms({ ...numbers, waitingInRelay: 2500, waitingPerAddress: 1200 });
  const host = addHost(rooms);
  const [first, second] = [addGuest(rooms, 'a'), addGuest(rooms, 'b')];
  host.member.receive(frame(1, 1));
  host.member.receive(frame(2, ...Array.from({ length: 1000 }, () => 0)));
  expect(first.peer.got).toContain('cut');
  expect(second.peer.got).toHaveLength(1);
  expect(rooms.waiting()).toBe(2024);
});

test('what waits from a guest that has left still counts, and can be forgotten', () => {
  const rooms = createRooms({ ...numbers, waitingPerAddress: 3000 });
  addHost(rooms);
  const gone = addGuest(rooms);
  gone.member.receive(new Uint8Array(1000));
  gone.member.leave();
  expect(rooms.waiting()).toBe(2024);
  const next = addGuest(rooms);
  next.member.receive(new Uint8Array(1));
  expect(rooms.waiting()).toBe(1025);
  expect(next.peer.got).toEqual([]);
});

// A guest at an address of its own sends one message to a host that has begun to take it, and
// leaves.
const stick = (rooms: Rooms, n: number): Guest => {
  const host = addHost(rooms, `stuck ${n}`, 'bad');
  const guest = addGuest(rooms, `bad guest ${n}`, `stuck ${n}`);
  guest.member.receive(new Uint8Array(1000));
  host.peer.start();
  guest.member.leave();
  return host;
};

test('hosts that take only a part pay for it themselves, and nobody elsewhere does', () => {
  const rooms = createRooms({
    ...numbers,
    waitingForGuest: 4000,
    waitingPerAddress: 4500,
    waitingInRelay: 6000,
  });
  const stuck = [1, 2, 3, 4, 5, 6].map((n) => stick(rooms, n));
  // Two of 2024 fit under the ceiling of their address.
  expect(rooms.waiting()).toBe(4048);
  expect(stuck.filter(({ peer }) => peer.got.includes('cut'))).toHaveLength(4);
  const host = addHost(rooms);
  const reader = addGuest(rooms, 'good');
  for (const n of [1, 2, 3]) host.member.receive(frame(1, n));
  expect(reader.peer.got).toEqual([[1], [2], [3]]);
  expect(host.peer.got).not.toContain('cut');
  expect(rooms.waiting()).toBeLessThanOrEqual(6000);
});

test('a host is out of its room once it is cut, and its guests hear it', () => {
  const rooms = createRooms({ ...numbers, waitingPerAddress: 3000 });
  const host = addHost(rooms);
  const guest = addGuest(rooms);
  guest.member.receive(new Uint8Array(1000));
  host.peer.start();
  // One message with nothing else waiting for the host is taken, and the second is too much.
  expect(host.peer.got).not.toContain('cut');
  guest.member.receive(new Uint8Array(1000));
  host.peer.start();
  expect(host.peer.got).toContain('cut');
  expect(guest.peer.got).toContainEqual({ type: 'host_left' });
  expect(rooms.waiting()).toBe(0);
});

test('a guest that is cut pays only for what that frees', () => {
  const rooms = createRooms({ ...numbers, waitingPerAddress: 2100 });
  const host = addHost(rooms);
  const [begun, other] = [addGuest(rooms), addGuest(rooms)];
  begun.member.receive(new Uint8Array(1000));
  host.peer.start();
  other.member.receive(new Uint8Array(1));
  other.member.receive(new Uint8Array(1));
  // 2024 for the host, and 2050 for the address of both guests.
  expect(rooms.waiting()).toBe(4074);
  expect([...begun.peer.got, ...other.peer.got, ...host.peer.got]).not.toContain('cut');
});

test('a single message is taken for a host too, however much others there have waiting', () => {
  const rooms = createRooms({ ...numbers, waitingPerAddress: 2500 });
  const host = addHost(rooms, 'room', 'home');
  const elsewhere = addHost(rooms, 'other');
  const neighbour = addGuest(rooms, 'home', 'other');
  const guest = addGuest(rooms, 'home');
  elsewhere.member.receive(frame(1, 1));
  guest.member.receive(new Uint8Array(1000));
  host.peer.start();
  expect(host.peer.got).not.toContain('cut');
  expect(neighbour.peer.got).toContain('cut');
});

test('that also holds for a guest at the same address as its host', () => {
  const rooms = createRooms({ ...numbers, waitingPerAddress: 1500 });
  const host = addHost(rooms, 'room', 'home');
  const guest = addGuest(rooms, 'home');
  host.peer.isQuick = true;
  guest.member.receive(new Uint8Array(1000));
  expect(rooms.waiting()).toBe(2024);
  expect([...host.peer.got, ...guest.peer.got]).not.toContain('cut');
});
