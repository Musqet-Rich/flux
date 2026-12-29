import type { RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';

// Opens a dialog over the page as long as it is drawn. The browser keeps the focus in it, and gives
// it back to what had it before. If nothing had, as after a reload, it goes to the first of `or`.
export const useWindow = (or: string): RefObject<HTMLDialogElement | null> => {
  const element = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = element.current;
    dialog?.showModal();
    return () => {
      if (dialog === null) return;
      dialog.close();
      const { activeElement } = document;
      const isLost = activeElement === document.body || dialog.contains(activeElement);
      if (isLost) document.querySelector<HTMLElement>(or)?.focus({ preventScroll: true });
    };
  }, [or]);
  return element;
};
