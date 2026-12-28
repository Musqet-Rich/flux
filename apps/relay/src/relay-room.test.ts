import { expect, test } from 'vitest';

import { addGuest, addHost, frame, numbers } from '../test/fake-rooms.ts';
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
  const rooms = createRooms({ ...numbers, waitingInRelay: 1500, waitingPerAddress: 1200 });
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
