import type { MouseEvent, PointerEvent } from 'react';
import { useEffect, useState } from 'react';

import { HeldPress } from '../page/held-press.ts';
import { useWatched } from './useWatched.ts';

export interface HeldButton {
  // It was held long enough, and what it does then is done once it is let go.
  isLong: boolean;
  // For the button.
  hears: {
    onPointerDown: (event: PointerEvent) => void;
    onPointerMove: (event: PointerEvent) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
    onPointerLeave: () => void;
    onContextMenu: (event: MouseEvent) => void;
    onClick: (event: MouseEvent) => void;
  };
}

// A button that does something else when it is held down. Nothing to `act` on: an ordinary button.
export const useHeldPress = (act: (() => void) | undefined): HeldButton => {
  const [press] = useState(() => new HeldPress());
  useEffect(() => press.cancel, [press]);
  return {
    isLong: useWatched(press.isLong),
    hears: {
      onPointerDown: (event) => {
        // Also with nothing to act on, or the click of an earlier long press would be taken for this one's.
        press.forget();
        if (act !== undefined && event.button === 0) press.down(event);
      },
      onPointerMove: (event) => {
        press.move(event);
      },
      onPointerUp: () => {
        if (!press.up()) return;
        // The two ways came to the same while it was held, so it is a click like any other.
        if (act === undefined) press.forget();
        else act();
      },
      onPointerCancel: press.cancel,
      onPointerLeave: press.cancel,
      // A phone opens its own menu for a long press.
      onContextMenu: (event) => {
        if (act !== undefined) event.preventDefault();
      },
      onClick: (event) => {
        if (press.isItsClick(event)) event.preventDefault();
      },
    },
  };
};
