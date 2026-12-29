import type { TouchEventHandler } from 'react';
import { useRef } from 'react';

import type { Point } from '../page/swipe-direction.ts';
import { swipeDirection } from '../page/swipe-direction.ts';

export interface SwipeHandlers {
  onTouchStart: TouchEventHandler;
  onTouchEnd: TouchEventHandler;
}

// Hears a swipe to the side with one finger. What scrolls sideways itself keeps its own, and while
// a menu is open the finger is for that.
export const useSwipe = (swiped: (direction: 'left' | 'right') => void): SwipeHandlers => {
  const from = useRef<Point>(undefined);
  return {
    onTouchStart: ({ touches, target }) => {
      const touch = touches.item(0);
      const isOwn =
        target instanceof Element && target.closest('pre, .wide, textarea, input') !== null;
      const isMenu = document.querySelector(':popover-open') !== null;
      const isSwipe = touch !== null && touches.length === 1 && !isOwn && !isMenu;
      from.current = isSwipe ? { x: touch.clientX, y: touch.clientY } : undefined;
    },
    onTouchEnd: ({ changedTouches }) => {
      const touch = changedTouches.item(0);
      const start = from.current;
      from.current = undefined;
      if (touch === null || start === undefined) return;
      const to = { x: touch.clientX, y: touch.clientY };
      const direction = swipeDirection(start, to, innerWidth);
      if (direction !== undefined) swiped(direction);
    },
  };
};
