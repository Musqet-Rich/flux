import type { Standing } from './standing.ts';

// How the session that is on screen stood when it was opened. The list keeps it in that place, so
// that a chat you are reading does not jump about beside you.
export interface Hold {
  session: string;
  // Missing while the list is not there yet, as after a reload.
  standing: Standing | undefined;
  // The operator has put it somewhere, so it goes there.
  isReleased: boolean;
}

// The same object as long as nothing changes.
export const nextHold = (
  hold: Hold | undefined,
  session: string | undefined,
  standing: Standing | undefined,
): Hold | undefined => {
  if (session === undefined) return undefined;
  if (hold?.session !== session) return { session, standing, isReleased: false };
  return hold.standing === undefined && standing !== undefined ? { ...hold, standing } : hold;
};
