import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

import type { Goal } from '../chat/sought.ts';
import { pinnedMessage } from '../page/pinned-message.ts';

// Brings what this is given to into sight, with the focus on it, once it is what was sought.
// Again for each search that leads to it, as the operator may have scrolled away.
// Not if they write something by now.
export const useSoughtItem = (goal: Goal | undefined): RefObject<HTMLDivElement | null> => {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { current } = element;
    if (goal === undefined || goal.isWriting === true || current === null) return;
    current.scrollIntoView({ block: 'start' });
    pinnedMessage.pin(current);
    current.focus({ preventScroll: true });
  }, [goal]);
  return element;
};
