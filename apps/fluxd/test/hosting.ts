import type { Room } from '../src/connection/room.ts';
import type { BadRelay, Caller } from './bad-relay.ts';
import { badRelay } from './bad-relay.ts';
import type { BoxAtRelay } from './box-at-relay.ts';
import { boxAtRelay } from './box-at-relay.ts';

export interface Connected extends BoxAtRelay {
  caller: Caller;
}

export interface Hosting extends Connected {
  room: Room;
}

// A box, and its connection as a scripted relay sees it.
export const connected = async (relay?: BadRelay): Promise<Connected> => {
  const { url, callers } = relay ?? (await badRelay());
  const box = await boxAtRelay(url);
  return { ...box, caller: await callers.next() };
};

// Until it does not wait here any more.
export const sent = (room: Room, guest: number, sealed: Uint8Array<ArrayBuffer>): Promise<void> =>
  new Promise((resolve) => {
    room.send(guest, sealed, resolve);
  });

// Some rounds from us to the relay. Whatever was on its way to us has come by then.
export const rounds = async ({ caller, room }: Pick<Hosting, 'caller' | 'room'>): Promise<void> => {
  for (const _ of Array.from({ length: 50 })) {
    room.send(1, new Uint8Array(1), () => {});
    // oxlint-disable-next-line eslint/no-await-in-loop
    await caller.data.next();
  }
};

// The same, once the room is its own.
export const hosting = async (relay?: BadRelay): Promise<Hosting> => {
  const box = await connected(relay);
  await box.caller.letIn();
  return { ...box, room: await box.rooms.next() };
};
