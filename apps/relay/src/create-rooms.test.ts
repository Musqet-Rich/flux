import { limits } from '@flux/protocol';
import { expect, test } from 'vitest';

import { addGuest, addHost, fakePeer, frame, memberOf, numbers } from '../test/fake-rooms.ts';
import type { GuestJoin } from './create-rooms.ts';
import { createRooms } from './create-rooms.ts';

test('a guest is told at once that there is no host, and later that one came and left', () => {
  const rooms = createRooms(numbers);
  const guest = fakePeer();
  rooms.joinGuest('room', 'a', guest);
  expect(guest.got).toEqual([{ ok: true }, { type: 'no_host' }]);
  const host = fakePeer();
  const member = rooms.joinHost('room', 'host', host);
  expect(host.got).toEqual([{ ok: true }, { type: 'guest_joined', guest: 1 }]);
  member.leave();
  expect(guest.got.slice(2)).toEqual([{ type: 'host_joined' }, { type: 'host_left' }]);
});

test('the host hears of every guest once when it comes and once when it goes', () => {
  const rooms = createRooms(numbers);
  const host = addHost(rooms);
  const guest = fakePeer();
  const member = memberOf(rooms.joinGuest('room', 'a', guest));
  expect(guest.got).toEqual([{ ok: true }]);
  member.leave();
  member.leave();
  expect(host.peer.got).toEqual([
    { type: 'guest_joined', guest: 1 },
    { type: 'guest_left', guest: 1 },
  ]);
});

test("a guest's data goes to its host only, and the host's to the guest it names only", () => {
  const rooms = createRooms(numbers);
  const host = addHost(rooms);
  const elsewhere = addHost(rooms, 'other');
  const [first, second] = [addGuest(rooms), addGuest(rooms)];
  const stranger = addGuest(rooms, 'a', 'other');
  for (const { peer } of [host, elsewhere]) peer.got.length = 0;

  expect(second.member.receive(new Uint8Array([7]))).toBeUndefined();
  expect(host.member.receive(frame(1, 8, 9))).toBeUndefined();
  // The third guest is in the other room.
  expect(host.member.receive(frame(3, 6))).toBeUndefined();

  expect(host.peer.got).toEqual([[0, 0, 0, 2, 7]]);
  expect(first.peer.got).toEqual([[8, 9]]);
  expect(second.peer.got).toEqual([]);
  expect(stranger.peer.got).toEqual([]);
  expect(elsewhere.peer.got).toEqual([]);
});

test('data that cannot be a frame ends the connection it came on', () => {
  const rooms = createRooms(numbers);
  const guest = addGuest(rooms);
  const big = new Uint8Array(limits.frame + 1);
  expect(guest.member.receive(new Uint8Array())).toBe('malformed');
  expect(guest.member.receive(big)).toBe('too_large');
  expect(guest.member.receive(big.subarray(1))).toBeUndefined();
  const host = addHost(rooms);
  expect(host.member.receive(new Uint8Array(4))).toBe('malformed');
});

test('a new host takes the place of the old one, which can do nothing any more', () => {
  const rooms = createRooms(numbers);
  const guest = addGuest(rooms);
  const old = addHost(rooms);
  guest.peer.got.length = 0;
  const host = fakePeer();
  rooms.joinHost('room', 'host', host);
  expect(old.peer.got).toEqual(['replaced']);
  expect(host.got).toEqual([{ ok: true }, { type: 'guest_joined', guest: 1 }]);
  expect(guest.peer.got).toEqual([{ type: 'host_left' }, { type: 'host_joined' }]);

  guest.peer.got.length = 0;
  old.member.receive(frame(1, 5));
  old.member.drop(1);
  old.member.leave();
  expect(guest.peer.got).toEqual([]);
  guest.member.receive(new Uint8Array([7]));
  expect(host.got.at(-1)).toEqual([0, 0, 0, 1, 7]);
  expect(old.peer.got).toEqual(['replaced']);
});

test('the host drops a guest of its own room, and a guest drops nobody', () => {
  const rooms = createRooms(numbers);
  const host = addHost(rooms);
  const [guest, other] = [addGuest(rooms), addGuest(rooms)];
  const stranger = addGuest(rooms, 'a', 'other');
  host.peer.got.length = 0;
  other.member.drop(1);
  host.member.drop(3);
  host.member.drop(99);
  expect([guest, stranger, host].flatMap(({ peer }) => peer.got)).toEqual([]);

  host.member.drop(1);
  expect(guest.peer.got).toEqual(['dropped']);
  expect(host.peer.got).toEqual([{ type: 'guest_left', guest: 1 }]);
  host.member.receive(frame(1, 5));
  expect(guest.peer.got).toEqual(['dropped']);
  expect(other.peer.got).toEqual([]);
});

test('no guest number is used twice, not even in a room that was empty in between', () => {
  const rooms = createRooms({ ...numbers, firstGuest: 0xff_ff_ff_fe });
  const first = addGuest(rooms);
  first.member.leave();
  expect(rooms.size()).toBe(0);
  const host = addHost(rooms);
  const second = addGuest(rooms);
  expect(host.peer.got).toEqual([{ type: 'guest_joined', guest: 0xff_ff_ff_ff }]);
  second.member.leave();
  expect(rooms.joinGuest('room', 'a', fakePeer())).toEqual({ ok: false, error: 'relay_full' });
});

test('a room holds so many guests, and so many from one address', () => {
  const rooms = createRooms(numbers);
  addGuest(rooms, 'a');
  const second = addGuest(rooms, 'a');
  const join = (address: string, room = 'room'): GuestJoin =>
    rooms.joinGuest(room, address, fakePeer());
  expect(join('a')).toEqual({ ok: false, error: 'too_many_from_address' });
  expect(join('a', 'other').ok).toBe(true);
  expect(join('b').ok).toBe(true);
  expect(join('c')).toEqual({ ok: false, error: 'room_full' });
  second.member.leave();
  expect(join('a').ok).toBe(true);
});

test('a guest that was dropped reaches the host no more', () => {
  const rooms = createRooms(numbers);
  const host = addHost(rooms);
  const guest = addGuest(rooms);
  host.member.drop(1);
  host.peer.got.length = 0;
  expect(guest.member.receive(new Uint8Array([7]))).toBeUndefined();
  expect(host.peer.got).toEqual([]);
});

test('a host that takes over an otherwise empty room is found there', () => {
  const rooms = createRooms(numbers);
  const old = addHost(rooms);
  addHost(rooms);
  old.member.leave();
  const guest = fakePeer();
  rooms.joinGuest('room', 'a', guest);
  expect(guest.got).toEqual([{ ok: true }]);
});

test('an empty room is forgotten', () => {
  const rooms = createRooms(numbers);
  const host = addHost(rooms);
  const guest = addGuest(rooms);
  host.member.leave();
  expect(rooms.size()).toBe(1);
  guest.member.leave();
  expect(rooms.size()).toBe(0);
  rooms.joinGuest('room', 'a', fakePeer());
  // A second goodbye from somebody who left does not touch the new room.
  guest.member.leave();
  expect(rooms.size()).toBe(1);
});
