import type { RefObject } from 'react';
import { useEffect } from 'react';

import { moveFocus } from '../search/move-focus.ts';

// The arrow keys in the window of the search, for as long as it is drawn.
export const useArrowKeys = (element: RefObject<HTMLElement | null>): void => {
  useEffect(() => {
    const { current } = element;
    const pressed = (event: KeyboardEvent): void => {
      const field = current?.querySelector('input');
      if (event.isComposing || !field) return;
      const rows = [...(current?.querySelectorAll<HTMLElement>('.res') ?? [])];
      if (moveFocus(event, field, rows)) event.preventDefault();
    };
    current?.addEventListener('keydown', pressed);
    return () => {
      current?.removeEventListener('keydown', pressed);
    };
  }, [element]);
};
