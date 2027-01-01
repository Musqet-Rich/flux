import type { MouseEvent, RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';

type Panel = RefObject<HTMLDialogElement | null>;
type Button = RefObject<HTMLButtonElement | null>;

export interface NewMenuState {
  panel: Panel;
  button: Button;
  isOpen: boolean;
  // Before a press, and at it. The browser closes an open menu in between, and a press on its own button
  // is not to open it again.
  aims: () => void;
  press: (event: MouseEvent) => void;
  close: () => void;
  // The browser closes it, whatever for. To be told before it does: what it says after that comes late, and
  // until then a press would find the menu open.
  closed: () => void;
}

const margin = 8;

// Beside its button, where there is more room. It may grow while it is open.
const place = ({ style, offsetWidth }: HTMLElement, button: HTMLElement): void => {
  const at = button.getBoundingClientRect();
  const [above, below] = [at.top - margin, innerHeight - at.bottom - margin];
  const isBelow = below >= Math.min(above, 360);
  const left = Math.max(margin, Math.min(at.left, innerWidth - offsetWidth - margin));
  style.left = `${String(left)}px`;
  style.top = isBelow ? `${String(at.bottom)}px` : 'auto';
  style.bottom = isBelow ? 'auto' : `${String(innerHeight - at.top)}px`;
  style.maxHeight = `${String(isBelow ? below : above)}px`;
};

// What closes it and the browser does not see to: a tap beside a sheet, which is one on the dialog itself,
// and the keyboard that goes on to something else, which a menu would cover.
const useClosers = (panel: Panel, button: Button): void => {
  useEffect(() => {
    const its = panel.current;
    const tapped = ({ target }: Event): void => {
      if (target === its && its?.open === true) its.close();
    };
    const own = button.current;
    const left = (event: Event): void => {
      const to = event instanceof FocusEvent ? event.relatedTarget : null;
      const isGone = to instanceof Node && its?.contains(to) === false && to !== own;
      if (isGone && !its.open) its.hidePopover();
    };
    its?.addEventListener('click', tapped);
    for (const one of [its, own]) one?.addEventListener('focusout', left);
    return () => {
      its?.removeEventListener('click', tapped);
      for (const one of [its, own]) one?.removeEventListener('focusout', left);
    };
  }, [panel, button]);
};

// It goes with its button when the window changes. It does not close: the keyboard of a tablet changes it too.
const useFollowing = (panel: Panel, button: Button, isBeside: boolean): void => {
  useEffect(() => {
    const again = (): void => {
      if (panel.current !== null && button.current !== null) place(panel.current, button.current);
    };
    if (isBeside) window.addEventListener('resize', again);
    return () => {
      window.removeEventListener('resize', again);
    };
  }, [panel, button, isBeside]);
};

// One menu of the screen for a new session: beside its button, or on a phone a sheet over the page. Either
// way the browser closes it at Escape, and gives the focus back to the button.
export const useNewMenu = (isPhone: boolean): NewMenuState => {
  const panel: Panel = useRef(null);
  const button: Button = useRef(null);
  const wasOpen = useRef(false);
  const [isOpen, setIsOpen] = useState(false);
  useClosers(panel, button);
  useFollowing(panel, button, isOpen && !isPhone);
  const close = (): void => {
    if (!isOpen) return;
    if (isPhone) panel.current?.close();
    else panel.current?.hidePopover();
    setIsOpen(false);
  };
  const open = (): void => {
    const [menu, its] = [panel.current, button.current];
    if (menu === null || its === null) return;
    // Safari gives a button no focus at a press, and then there is nothing to give back.
    its.focus({ preventScroll: true });
    if (isPhone) menu.showModal();
    else {
      menu.showPopover();
      place(menu, its);
    }
    menu.querySelector<HTMLElement>('input:checked')?.focus();
    setIsOpen(true);
  };
  return {
    panel,
    button,
    isOpen,
    aims: () => {
      wasOpen.current = isOpen;
    },
    press: ({ detail }) => {
      if (isOpen) close();
      // By a key there is no count, and what a pointer began before is no matter.
      else if (!wasOpen.current || detail === 0) open();
      wasOpen.current = false;
    },
    close,
    closed: () => {
      setIsOpen(false);
    },
  };
};
