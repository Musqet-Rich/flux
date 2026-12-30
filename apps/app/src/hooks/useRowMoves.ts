import type { RefObject } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Inbox } from '../list/inbox.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { RowMover } from '../list/row-mover.ts';
import type { DropMark } from '../page/drop-mark.ts';
import { useWatched } from './useWatched.ts';

export interface RowMoves extends Pick<RowMover, 'moveBy' | 'choices'> {
  // What the rows are in.
  list: RefObject<HTMLDivElement | null>;
  // Where the row that is dragged would go.
  mark: DropMark | null;
  // Where the last one went, for a screen reader.
  said: string;
}

export const useRowMoves = (inbox: Inbox, places: InboxPlaces): RowMoves => {
  const list = useRef<HTMLDivElement>(null);
  const [mover] = useState(() => new RowMover(places));
  useLayoutEffect(() => {
    mover.show(inbox);
  }, [mover, inbox]);
  useEffect(() => (list.current === null ? undefined : mover.drag.attach(list.current)), [mover]);
  return {
    list,
    mark: useWatched(mover.drag.mark),
    said: useWatched(mover.said),
    moveBy: mover.moveBy,
    choices: mover.choices,
  };
};
