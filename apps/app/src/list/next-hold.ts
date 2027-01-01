import { groupOf } from './group-of.ts';
import type { Standing } from './standing.ts';

// What decides where a session is in the list.
export interface HeldPlace {
  standing: Standing;
  // When it came to stand so.
  since: number;
}

// Where the session that is open is in the list, so that it does not jump about beside the chat you read.
export interface Hold {
  session: string;
  // Its place outside Needs you: the first one it had there since it was opened. It goes back to that one,
  // but not to where it was put away.
  usual: HeldPlace | undefined;
  // Where its row is now. Missing while the list is not there yet, as after a reload.
  shown: HeldPlace | undefined;
  // The operator has put it somewhere, so it goes there.
  isReleased: boolean;
}

interface Now {
  // No chat is on screen beside the list, so its row goes where it belongs.
  isFree: boolean;
  // The operator presses or types in the list, so its row stays where it is until that is over.
  isBusy: boolean;
}

const isNeeds = (place: HeldPlace | undefined): boolean =>
  place !== undefined && groupOf(place.standing) === 'needs';

const isAway = (place: HeldPlace | undefined): boolean =>
  place?.standing === 'settled' || place?.standing === 'snoozed';

const isSame = (a: HeldPlace | undefined, b: HeldPlace | undefined): boolean =>
  a?.standing === b?.standing && a?.since === b?.since;

const placesOf = (
  { usual, shown, isReleased }: Hold,
  { standing, since }: HeldPlace,
  isFree: boolean,
): Pick<Hold, 'usual' | 'shown'> => {
  const real = { standing, since };
  if (isFree || isReleased) return { usual: undefined, shown: real };
  // Among those that need you it stays where it came in.
  if (isNeeds(real)) {
    return { usual: isAway(usual) ? undefined : usual, shown: isNeeds(shown) ? shown : real };
  }
  return { usual: usual ?? real, shown: usual ?? real };
};

// `place` is where it belongs. The same object as long as nothing changes.
export const nextHold = (
  before: Hold | undefined,
  session: string | undefined,
  place: HeldPlace | undefined,
  { isFree, isBusy }: Now,
): Hold | undefined => {
  if (session === undefined) return undefined;
  const hold =
    before?.session === session
      ? before
      : { session, usual: undefined, shown: undefined, isReleased: false };
  if (place === undefined || (isBusy && hold.shown !== undefined)) return hold;
  const next = placesOf(hold, place, isFree);
  return isSame(next.usual, hold.usual) && isSame(next.shown, hold.shown)
    ? hold
    : { ...hold, ...next };
};
