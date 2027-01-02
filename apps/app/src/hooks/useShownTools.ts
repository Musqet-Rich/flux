import type { RefObject } from 'react';
import { useContext, useEffect, useRef, useState } from 'react';

import { openStepsContext } from '../page/open-steps-context.ts';
import type { ListedTool } from '../page/open-steps.ts';

export interface ShownTools {
  tools: readonly ListedTool[];
  isMore: boolean;
  more: () => void;
  // For the list, whose first new row takes the focus after `more`.
  rows: RefObject<HTMLUListElement | null>;
}

// A turn may have thousands, and each is a row with a button.
const atOnce = 100;

// The tools of a turn that is over, as many as are shown at once. `said`: what its box has, once that is here.
export const useShownTools = (
  turn: string,
  said: readonly ListedTool[] | undefined,
): ShownTools => {
  const steps = useContext(openStepsContext);
  // What was open while the turn ran stays there until the whole list is.
  const [handed] = useState(() => steps?.tools(turn) ?? []);
  const [{ most, firstNew }, setShown] = useState({ most: atOnce, firstNew: -1 });
  const rows = useRef<HTMLUListElement>(null);
  const tools = said ?? handed;
  // The whole list may have more before the last one that was handed on.
  const lastHanded = handed.at(-1)?.id;
  const last = tools.findLastIndex(
    ({ id }) => id === lastHanded || steps?.isOpen(`${turn} ${id}`) === true,
  );
  const shown = Math.max(most, last + 1);
  // Kept, so that no row goes again once it was there, as when an open one is closed.
  if (shown > most) setShown({ most: shown, firstNew });
  useEffect(() => {
    rows.current?.children[firstNew]?.querySelector('button')?.focus();
  }, [firstNew]);
  return {
    tools: tools.slice(0, shown),
    isMore: tools.length > shown,
    // Whoever goes on with the keys is at the first new one, and not behind them all.
    more: () => {
      setShown({ most: shown + atOnce, firstNew: shown });
    },
    rows,
  };
};
