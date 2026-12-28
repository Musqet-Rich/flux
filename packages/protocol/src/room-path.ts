import { ids } from './ids.ts';

// Not V2's `/ws/`, so one address can send each to its own relay.
const prefix = '/v3/';

// Where a room is at the relay. The room's name is the id of the box that hosts it, and it is in
// the address of the WebSocket because the first message of a guest names no room.
const of = (box: string): string => prefix + box;

// The room a path names, or nothing if it names none.
const read = (path: string): string | undefined => {
  const room = path.slice(prefix.length);
  return path.startsWith(prefix) && ids.isMember(room) ? room : undefined;
};

export const roomPath: { of: typeof of; read: typeof read } = { of, read };
