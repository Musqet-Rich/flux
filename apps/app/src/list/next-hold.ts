import type { Standing } from './standing.ts';

// What decides where a session is in the list.
export interface HeldPlace {
  standing: Standing;
  // When it came to stand so.
  since: number;
}

// Where the session that is on screen was when it was opened. The list keeps it there, so that a
// chat you are reading does not jump about beside you.
export interface Hold {
  session: string;
  // Missing while the list is not there yet, as after a reload.
  place: HeldPlace | undefined;
  // The operator has put it somewhere, so it goes there.
  isReleased: boolean;
}

// The same object as long as nothing changes.
export const nextHold = (
  hold: Hold | undefined,
  session: string | undefined,
  place: HeldPlace | undefined,
): Hold | undefined => {
  if (session === undefined) return undefined;
  if (hold?.session !== session) return { session, place, isReleased: false };
  return hold.place === undefined && place !== undefined ? { ...hold, place } : hold;
};
