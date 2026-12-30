import type { SessionRow } from '@flux/protocol';
import { useEffect } from 'react';

import { unseenTurn } from '../chat/unseen-turn.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

const nothing = (): void => {};

// Says that the operator has had the result of the last turn on screen. If the box does not take
// it, nothing is lost: it is said again the next time the session is opened. `isShown`: as far as
// the page itself can be seen.
export const useSeen = (
  { connection, isVisible }: Pick<AppParts, 'connection' | 'isVisible'>,
  row: SessionRow,
  isShown: boolean,
): void => {
  const { session, stamps } = row;
  const turn = useWatched(isVisible) && isShown ? unseenTurn(row) : undefined;
  const stamp = stamps?.seen ?? null;
  const { set } = connection;
  useEffect(() => {
    if (turn === undefined) return;
    const body = { name: 'seen', value: turn };
    set({ kind: 'session.mark', session, body, stamp }).catch(nothing);
  }, [set, session, turn, stamp]);
};
