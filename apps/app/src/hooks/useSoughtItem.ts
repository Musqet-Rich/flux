import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

import { pinnedMessage } from '../page/pinned-message.ts';

// Brings what this is given to into sight, with the focus on it, once it is what was sought.
export const useSoughtItem = (isSought: boolean): RefObject<HTMLDivElement | null> => {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { current } = element;
    if (!isSought || current === null) return;
    current.scrollIntoView({ block: 'start' });
    pinnedMessage.pin(current);
    current.focus({ preventScroll: true });
  }, [isSought]);
  return element;
};
