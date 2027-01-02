import type { Room, RoomEvents } from './room.ts';

type Hosting = (room: Room) => RoomEvents;

export interface Arrival {
  // Whether this box is in its room at the relay that it is to be reached at. It is not while it still
  // is at the one before.
  isThere: () => boolean;
  // Waits until it is. Gives whether it came to that in time, before whoever waits was gone.
  within: (seconds: number, gone: AbortSignal) => Promise<boolean>;
  // Whether this box is on its way to its room at this relay, or back to it, and not there yet.
  isDue: (relay: string) => boolean;
  // What to host with at this relay, so that it is known here.
  at: (relay: string, hosting: Hosting) => Hosting;
  // Another relay may have been chosen.
  look: () => void;
}

// Knows at which relay this box is in its room. `relays` is where it is to be reached, as it is now.
export const arrival = (relays: () => readonly string[]): Arrival => {
  let here: string | undefined;
  let due: string | undefined;
  const waiting = new Set<() => void>();
  const isThere = (): boolean => here !== undefined && here === relays()[0];
  const look = (): void => {
    if (isThere()) for (const arrived of waiting) arrived();
  };
  return {
    isThere,
    look,
    isDue: (relay) => relay === due && relay !== here,
    within: async (seconds, gone) => {
      if (gone.aborted) return false;
      if (isThere()) return true;
      const { promise, resolve } = Promise.withResolvers<boolean>();
      const arrived = (): void => {
        resolve(true);
      };
      const giveUp = (): void => {
        resolve(false);
      };
      const late = setTimeout(giveUp, seconds * 1000);
      gone.addEventListener('abort', giveUp);
      waiting.add(arrived);
      try {
        return await promise;
      } finally {
        clearTimeout(late);
        gone.removeEventListener('abort', giveUp);
        waiting.delete(arrived);
      }
    },
    at: (relay, hosting) => {
      due = relay;
      return (room) => {
        const events = hosting(room);
        here = relay;
        look();
        return {
          ...events,
          over: () => {
            here = undefined;
            events.over();
          },
        };
      };
    },
  };
};
